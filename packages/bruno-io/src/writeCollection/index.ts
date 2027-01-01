import fs from 'node:fs';
import path from 'node:path';
import type { BrunoCollection, BrunoItem } from '@usebruno/schema-types';
import { sanitizeName, getFilenameWithFormat } from '@usebruno/common/utils';
import {
  stringifyRequest,
  stringifyFolder,
  stringifyCollection,
  stringifyEnvironment,
  DEFAULT_COLLECTION_FORMAT,
  type CollectionFormat
} from '@usebruno/filestore';
import type { WriteCollectionOptions } from '../types';

const SUPPORTED_WRITE_ITEM_TYPES = ['http-request', 'graphql-request', 'grpc-request', 'ws-request'];

const HTTP_ITEM_TYPES = ['http-request', 'graphql-request'];

const COLLECTION_FILES: Record<CollectionFormat, string> = {
  bru: 'collection.bru',
  yml: 'opencollection.yml'
};

// Converters emit sparse request objects; fill what the serializers expect without dropping
// anything the item already carries.
const normalizeRequestItem = (item: BrunoItem): BrunoItem => {
  const request: Record<string, any> = item.request || {};

  return {
    ...item,
    seq: typeof item.seq === 'number' ? item.seq : 1,
    tags: item.tags || [],
    settings: item.settings || {},
    examples: item.examples || [],
    request: {
      ...request,
      ...(HTTP_ITEM_TYPES.includes(item.type) && { method: request.method || 'GET' }),
      url: request.url || '',
      headers: request.headers || [],
      params: request.params || [],
      auth: request.auth || {},
      body: request.body || {},
      script: request.script || {},
      vars: request.vars || { req: [], res: [] },
      assertions: request.assertions || [],
      tests: request.tests || '',
      docs: request.docs || ''
    }
  } as BrunoItem;
};

// Case-insensitive so siblings stay apart on case-insensitive filesystems (macOS, Windows)
const claimUniqueName = (name: string, claimedNames: Set<string>): string => {
  let uniqueName = name;
  for (let counter = 1; claimedNames.has(uniqueName.toLowerCase()); counter++) {
    uniqueName = `${name} (${counter})`;
  }
  claimedNames.add(uniqueName.toLowerCase());
  return uniqueName;
};

const writeItems = (items: BrunoItem[], dirPath: string, format: CollectionFormat): void => {
  const claimedFolderNames = new Set<string>();
  for (const item of items) {
    if (item.type === 'folder') {
      // A name like `...` sanitizes to '', which would join to dirPath and merge the folder into its parent
      const folderName = claimUniqueName(sanitizeName(item.filename || item.name) || 'Untitled Folder', claimedFolderNames);
      const folderPath = path.join(dirPath, folderName);
      fs.mkdirSync(folderPath, { recursive: true });

      if (item.root?.meta?.name) {
        const folderRoot = typeof item.seq === 'number'
          ? { ...item.root, meta: { ...item.root.meta, seq: item.seq } }
          : item.root;
        fs.writeFileSync(path.join(folderPath, `folder.${format}`), stringifyFolder(folderRoot, { format }));
      }

      writeItems(item.items || [], folderPath, format);
    } else if (SUPPORTED_WRITE_ITEM_TYPES.includes(item.type)) {
      const filename = sanitizeName(getFilenameWithFormat(item, format));
      fs.writeFileSync(path.join(dirPath, filename), stringifyRequest(normalizeRequestItem(item), { format }));
    } else {
      throw new Error(`Unsupported item type: ${item.type}`);
    }
  }
};

const writeCollectionInFormat = async (
  collection: BrunoCollection,
  outputDir: string,
  format: CollectionFormat
): Promise<string> => {
  const collectionFile = COLLECTION_FILES[format];
  if (!collectionFile) {
    throw new Error(`Unsupported format: ${format}`);
  }

  const brunoConfig: Record<string, unknown> = {
    type: 'collection',
    ignore: ['node_modules', '.git'],
    ...collection.brunoConfig,
    version: '1',
    // Last so a caller-supplied name (e.g. the CLI's --collection-name) wins over a stale brunoConfig.name
    name: collection.name
  };
  if (format === 'yml') {
    brunoConfig.opencollection = '1.0.0';
  }

  fs.mkdirSync(outputDir, { recursive: true });
  if (fs.readdirSync(outputDir).length > 0) {
    throw Object.assign(new Error(`Output directory is not empty: ${outputDir}`), { code: 'ENOTEMPTY' });
  }

  if (format === 'bru') {
    fs.writeFileSync(path.join(outputDir, 'bruno.json'), JSON.stringify(brunoConfig, null, 2));
  }
  fs.writeFileSync(
    path.join(outputDir, collectionFile),
    stringifyCollection((collection.root || {}) as BrunoCollection, brunoConfig, { format })
  );

  const environments = collection.environments || [];
  if (environments.length) {
    const envDirPath = path.join(outputDir, 'environments');
    fs.mkdirSync(envDirPath, { recursive: true });
    for (const env of environments) {
      fs.writeFileSync(path.join(envDirPath, sanitizeName(`${env.name}.${format}`)), stringifyEnvironment(env, { format }));
    }
  }

  writeItems(collection.items || [], outputDir, format);

  return outputDir;
};

/**
 * Writes a collection (as returned by `@usebruno/converters`) to `outputDir` as a Bruno
 * collection directory in the default (`yml`) format. `outputDir` is created if missing and must
 * otherwise be empty.
 */
export const writeCollection = (collection: BrunoCollection, outputDir: string): Promise<string> => {
  return writeCollectionInFormat(collection, outputDir, DEFAULT_COLLECTION_FORMAT);
};

/**
 * Same as `writeCollection`, but lets the caller pick the on-disk format.
 */
export const writeCollectionLegacy = (
  collection: BrunoCollection,
  outputDir: string,
  options: WriteCollectionOptions = {}
): Promise<string> => {
  return writeCollectionInFormat(collection, outputDir, options.format || DEFAULT_COLLECTION_FORMAT);
};
