# @usebruno/sqlite

SQLite storage for the Bruno API client. You author migrations as `.ts` and statements as `.sql`; the package compiles them into a typed data layer for the Electron main process.

## Entry point

`@usebruno/sqlite` (or `/node`) — main process only. Owns the DB and runs statements, using the built-in `node:sqlite`.

## Add a migration

```bash
npm run migration:new --workspace=packages/bruno-sqlite   # prompts for a name
```

This scaffolds a sequence-prefixed `migrations/<seq>_<name>.ts` file exporting `up` and `down`. Each returns the SQL to apply or revert the migration (a plain string also works):

```ts
export const up = (): string => {
  return 'CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT);';
}
export const down = (): string => {
  return 'DROP TABLE users;';
}
```

Migrations apply automatically (in prefix order) when the DB opens, and their content is hashed into a `_migrations` table so an already-applied migration can't be silently edited.

### Verify migrations

`npm run migration:verify` replays every migration against a throwaway `VACUUM INTO` copy of a real database, so it exercises them over actual data without touching the source DB. Point it at the DB with an absolute `DB_PATH`:

```bash
cp .env.example .env      # then set DB_PATH to an absolute path
npm run migration:verify --workspace=packages/bruno-sqlite
```

It fails if a migration errors, or if a migration's content no longer matches what was recorded when it was first applied to that DB.

### Schema

[`SCHEMA.md`](./SCHEMA.md) shows the schema the migrations produce: an ER diagram plus each table's columns, keys and indexes. The pre-commit hook regenerates it whenever a migration is staged; `npm run schema` regenerates it by hand.

Use the [SQLite Schema Viewer](https://sqlite-schema-viewer.usebruno.com/) to browse the current production schema and compare how it has changed across versions.

## Add statements (sqlc syntax)

Write them in `statements/*.sql` — multiple per file. Each starts with a `-- name:` annotation, and params are named (`@param`):

```sql
-- name: list_users :many
SELECT id, name, email FROM users ORDER BY name;

-- name: get_user :one
SELECT id, name, email FROM users WHERE id = @id;

-- name: create_user :exec
INSERT INTO users (name, email) VALUES (@name, @email);
```

| annotation | runs as | returns |
|---|---|---|
| `:one` | single row | row or `undefined` |
| `:many` | rows | array |
| `:exec` | write | `{ changes, lastInsertRowid }` |

Run `npm run generate` (or `build`) to compile statements into the typed registry.

## Use it — main process

```js
const { createDatabase } = require('@usebruno/sqlite');

const { db, statements } = createDatabase('/path/to/bruno.db');

statements.execute('create_user', { name: 'Ada', email: 'ada@example.com' });
const users = statements.execute('list_users');       // no params
const ada   = statements.execute('get_user', { id: 1 });
// db.close() on shutdown
```

Params are always an **object** keyed by the named parameters (no positional/array binding).

The package does not expose statements to a renderer. The host application registers its own IPC handler for each statement it wants to expose.

## Files

Rows are a poor home for a large payload, so the package ships a `files` table with a store in front
of it. Each entry is kept in whichever shape fits its size:

| size | stored as |
|---|---|
| up to 1MB | a `BLOB` on the row |
| over 1MB | a file next to the database, with the row pointing at it |

`createDatabase` returns the store alongside the statements:

```js
const { db, statements, files } = createDatabase('/path/to/bruno.db');

const entry = await files.write(buffer, { contentType: 'image/png' });  // { id, size, inline, contentType }
const bytes = await files.read(entry.id);                                // Uint8Array, or null
files.stat(entry.id);
await files.remove(entry.id);
```

`read` returns the whole payload, from the row or from the spilled file.

The files directory defaults to `<database path minus extension>-files`; pass `filesDir` to place it
elsewhere, and `inlineMaxBytes` to move the threshold.

### Encryption

Pass a 32-byte `encryptionKey` and every file is encrypted at rest, inline or spilled:

```js
const { files } = createDatabase('/path/to/bruno.db', { encryptionKey });
```

Each file is sealed with AES-256-GCM in fixed 64KB segments under a key derived from `encryptionKey`
and a per-file salt, so a later reader or writer can stream it in chunks of any size. A changed,
reordered, truncated or extended file fails to read. `size` stays the plaintext size; a sealed file
spills once its sealed size passes `inlineMaxBytes`. Files written before a key was given still read as
they are, and `files.encrypted` tells a caller not to copy a spilled file off disk directly. The
package takes the key and never stores it: keeping it is the caller's job.

To measure what encryption costs on a machine, run the benchmark. It writes and reads files from 100 B
to 500 MB with encryption off and on, in throwaway databases under the system temp folder, and prints
the results as Markdown tables:

```bash
npm run bench:encryption --workspace=packages/bruno-sqlite
npm run bench:encryption --workspace=packages/bruno-sqlite -- --max-mb=100   # stop at 100 MB
```

It needs about twice the largest size in free disk space, and several GB of memory at 500 MB.

### Lifetime

A file lives for as long as some row points at it. Declare that with a foreign key:

```sql
ALTER TABLE runner_responses ADD COLUMN body_file_id INTEGER REFERENCES files(id);
```

`files.collect()` reads the foreign keys back off the schema, deletes every row no table references,
removes the files they own, and sweeps files on disk that no row names. Nothing has to be registered
with the store — adding the column is enough. Call it at startup.

As a safety rule, when *no* table references `files` the store leaves rows alone: with no referrers
every row would look unreferenced. The disk sweep still runs.

### Reading files from the renderer

The package exposes no renderer API for files, just as for statements. Writes are main-process only; to let the renderer read a file, the host registers its own IPC handler for that read.

## Development

```bash
npm run build --workspace=packages/bruno-sqlite    # generate + bundle + types
npm run watch --workspace=packages/bruno-sqlite    # rebuild on change
npm run test  --workspace=packages/bruno-sqlite    # jest
```

`.sql` files are the only source of truth committed; `src/generated/` and `dist/` are git-ignored and produced by the build.
