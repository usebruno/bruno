import { open } from 'node:fs/promises';
import { extname } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MAX_BYTES = 256 * 1024;

export const readNativeDraft = async (file) => {
  const extension = extname(file).toLowerCase();
  if (!['.bru', '.yml', '.yaml'].includes(extension)) throw new Error('Choose a .bru, .yml or .yaml Socket.IO draft');
  const handle = await open(file, 'r');
  let text;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Invalid or oversized Socket.IO draft');
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > MAX_BYTES) throw new Error('Socket.IO draft is too large');
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset));
  } finally {
    await handle.close();
  }
  const { parseSocketIoBru, parseSocketIoYml } = require('../../packages/bruno-filestore/dist/cjs/index.js');
  return extension === '.bru' ? parseSocketIoBru(text) : parseSocketIoYml(text);
};

export const createNativeDraftActions = ({ dialog, window }) => ({
  load: async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Import experimental Socket.IO request',
      properties: ['openFile'],
      filters: [{ name: 'Socket.IO draft', extensions: ['bru', 'yml', 'yaml'] }]
    });
    if (result.canceled || !result.filePaths.length) return null;
    return readNativeDraft(result.filePaths[0]);
  }
});
