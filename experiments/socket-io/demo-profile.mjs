import { open, writeFile } from 'node:fs/promises';
import { connectionOptions } from './demo-ipc.mjs';

const MAX_PROFILE_BYTES = 16384;

// A demo-only profile format. Authentication, event arguments and URL query parameters
// are deliberately excluded because they may contain credentials or other sensitive data.
export const normalizeProfile = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.version !== 1) {
    throw new Error('Unsupported Socket.IO demo profile');
  }
  const { url, options } = connectionOptions(input);
  if (new URL(url).search) throw new Error('Remove URL query parameters before saving a profile');
  return { version: 1, url, path: options.path, transport: options.transports[0] };
};

export const serializeProfile = (config) => JSON.stringify(normalizeProfile({ ...config, version: 1 }), null, 2) + '\n';

export const parseProfile = (content) => {
  if (Buffer.byteLength(content) > MAX_PROFILE_BYTES) throw new Error('Socket.IO profile is too large');
  return normalizeProfile(JSON.parse(content));
};

export const createProfileActions = ({ dialog, window }) => ({
  save: async (config) => {
    const content = serializeProfile(config);
    if (Buffer.byteLength(content) > MAX_PROFILE_BYTES) throw new Error('Socket.IO profile is too large');
    const result = await dialog.showSaveDialog(window, {
      title: 'Save Socket.IO demo profile',
      defaultPath: 'socket-io-profile.json',
      filters: [{ name: 'JSON profile', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, content, { encoding: 'utf8', mode: 0o600 });
    return true;
  },
  load: async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Load Socket.IO demo profile',
      properties: ['openFile'],
      filters: [{ name: 'JSON profile', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePaths.length) return null;
    const handle = await open(result.filePaths[0], 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_PROFILE_BYTES) throw new Error('Invalid or oversized Socket.IO profile');
      const buffer = Buffer.alloc(MAX_PROFILE_BYTES + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset > MAX_PROFILE_BYTES) throw new Error('Socket.IO profile is too large');
      return parseProfile(buffer.subarray(0, offset).toString('utf8'));
    } finally {
      await handle.close();
    }
  }
});
