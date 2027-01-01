import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { Statements } from './statements';
import { createFileCipher, isEncrypted, type FileCipher } from './encryption';
import { INLINE_MAX_BYTES, CollectResult, FileData, FileEntry, FileWriteOptions } from '../shared/files';

type MetaRow = {
  id: number;
  content_type: string | null;
  size: number;
  file_name: string | null;
};

export type FileStoreOptions = {
  directory: string;
  inlineMaxBytes?: number;
  encryptionKey?: Uint8Array;
};

export type FileLocation = FileEntry & {
  path: string | null;
};

// A file's bytes are read only when asked for: inline ones come with the row, spilled ones from disk.
export type StoredFile = FileLocation & {
  read: () => Promise<Uint8Array>;
};

type FileRow = MetaRow & {
  data: Uint8Array | null;
};

const quoted = (identifier: string): string => `"${identifier.replace(/"/g, '""')}"`;

const SPILLED_FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.bin$/;

const toBytes = (data: FileData | null | undefined): Buffer => {
  if (data === null || data === undefined) return Buffer.alloc(0);
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
};

export class FileStore {
  _db: DatabaseSync;
  _statements: Statements;
  readonly directory: string;
  _inlineMaxBytes: number;
  _writing: Set<string> = new Set();
  _cipher: FileCipher | null;

  constructor(db: DatabaseSync, statements: Statements, options: FileStoreOptions) {
    this._db = db;
    this._statements = statements;
    this.directory = options.directory;
    this._inlineMaxBytes = options.inlineMaxBytes ?? INLINE_MAX_BYTES;
    this._cipher = options.encryptionKey ? createFileCipher(options.encryptionKey) : null;
  }

  get encrypted(): boolean {
    return this._cipher !== null;
  }

  async _open(stored: Uint8Array): Promise<Uint8Array> {
    if (!isEncrypted(stored)) return stored;
    if (this._cipher === null) throw new Error('the file is encrypted and the store has no key');
    return this._cipher.decrypt(stored);
  }

  pathFor(fileName: string): string {
    if (!SPILLED_FILE_NAME.test(fileName)) {
      throw new Error(`refusing to resolve an unexpected file name: ${fileName}`);
    }
    return join(this.directory, fileName);
  }

  async write(data: FileData | null, options: FileWriteOptions = {}): Promise<FileEntry> {
    const bytes = toBytes(data);
    const stored = this._cipher ? await this._cipher.encrypt(bytes) : bytes;
    const inline = stored.length <= this._inlineMaxBytes;
    const fileName = inline ? null : `${randomUUID()}.bin`;

    try {
      if (fileName) {
        this._writing.add(fileName);
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        if (process.platform !== 'win32') await chmod(this.directory, 0o700);
        await writeFile(this.pathFor(fileName), stored, { mode: 0o600 });
      }

      const result = this._statements.execute('insert_file', {
        content_type: options.contentType ?? null,
        size: bytes.length,
        data: inline ? stored : null,
        file_name: fileName
      }) as { lastInsertRowid: number | bigint };

      return { id: Number(result.lastInsertRowid), contentType: options.contentType ?? null, size: bytes.length, inline };
    } catch (err) {
      if (fileName) await this._remove(fileName);
      throw err;
    } finally {
      if (fileName) this._writing.delete(fileName);
    }
  }

  locate(id: number): FileLocation | null {
    const row = this._statements.execute('get_file_meta', { id }) as MetaRow | undefined;
    if (row === undefined) return null;
    return {
      id: row.id,
      contentType: row.content_type,
      size: row.size,
      inline: row.file_name === null,
      path: row.file_name === null ? null : this.pathFor(row.file_name)
    };
  }

  stat(id: number): FileEntry | null {
    const found = this.locate(id);
    if (found === null) return null;
    const { path, ...entry } = found;
    return entry;
  }

  findMany(ids: number[]): Map<number, StoredFile> {
    const rows = this._statements.execute('get_files', { ids: JSON.stringify(ids) }) as FileRow[];
    return new Map(rows.map((row) => {
      const path = row.file_name === null ? null : this.pathFor(row.file_name);
      const read = async (): Promise<Uint8Array> => this._open(path === null ? toBytes(row.data) : await readFile(path));
      return [row.id, { id: row.id, contentType: row.content_type, size: row.size, inline: path === null, path, read }];
    }));
  }

  async read(id: number): Promise<Uint8Array | null> {
    const found = this.findMany([id]).get(id);
    return found ? found.read() : null;
  }

  async remove(id: number): Promise<boolean> {
    const found = this.locate(id);
    if (found === null) return false;
    this._statements.execute('delete_file', { id });
    if (found.path !== null) await this._remove(found.path, true);
    return true;
  }

  referrers(): { table: string; column: string }[] {
    const rows = this._statements.execute('list_file_referrers') as {
      ref_table: string;
      ref_column: string;
    }[];
    return rows.map((row) => ({ table: row.ref_table, column: row.ref_column }));
  }

  async collect(): Promise<CollectResult> {
    return { rows: await this._deleteUnreferenced(), files: await this._sweepOrphans() };
  }

  _unreferencedStatement(): StatementSync | null {
    const referrers = this.referrers();
    if (referrers.length === 0) return null;

    const unreferenced = referrers
      .map(({ table, column }) => {
        const source = quoted(table);
        return `NOT EXISTS (SELECT 1 FROM ${source} WHERE ${source}.${quoted(column)} = files.id)`;
      })
      .join(' AND ');

    return this._db.prepare(`DELETE FROM files WHERE ${unreferenced} RETURNING file_name`);
  }

  async _deleteUnreferenced(): Promise<number> {
    const statement = this._unreferencedStatement();
    if (statement === null) return 0;

    const deleted = statement.all() as { file_name: string | null }[];
    for (const row of deleted) {
      if (row.file_name) await this._remove(row.file_name);
    }
    return deleted.length;
  }

  async _sweepOrphans(): Promise<number> {
    let entries: string[];
    try {
      entries = await readdir(this.directory);
    } catch {
      return 0;
    }

    const referenced = new Set(
      (this._statements.execute('list_file_names') as { file_name: string }[]).map((row) => row.file_name)
    );
    const orphans = entries.filter(
      (name) => SPILLED_FILE_NAME.test(name) && !referenced.has(name) && !this._writing.has(name)
    );

    for (const name of orphans) {
      await this._remove(name);
    }
    return orphans.length;
  }

  async _remove(fileName: string, absolute = false): Promise<void> {
    await rm(absolute ? fileName : this.pathFor(fileName), { force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

export const createFileStore = (db: DatabaseSync, statements: Statements, options: FileStoreOptions): FileStore =>
  new FileStore(db, statements, options);
