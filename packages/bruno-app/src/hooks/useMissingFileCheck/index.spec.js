import { renderHook, waitFor } from '@testing-library/react';
import { existsSync } from 'utils/filesystem';
import useMissingFileCheck from './index';

jest.mock('platform', () => ({ os: { family: 'Linux' } }));
jest.mock('utils/filesystem', () => ({ existsSync: jest.fn() }));

describe('useMissingFileCheck', () => {
  it('finds a file stored with Windows separators on POSIX', async () => {
    existsSync.mockImplementation(async (filePath) => filePath === '/collection/files/a.txt');

    const { result } = renderHook(() => useMissingFileCheck(['files\\a.txt'], '/collection'));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.missingPaths).toEqual([]);
  });

  it('reports a missing file by its stored path', async () => {
    existsSync.mockResolvedValue(false);

    const { result } = renderHook(() => useMissingFileCheck(['files\\a.txt'], '/collection'));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.missingPaths).toEqual(['files\\a.txt']);
  });
});
