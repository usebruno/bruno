import { normalizePath } from 'utils/common/path';
import { isWindowsOS } from 'utils/common/platform';

const toKey = (pathname) => (isWindowsOS() ? pathname.toLowerCase() : pathname);

export const tildify = (pathname, homePath) => {
  const shownPath = normalizePath(pathname) || pathname;
  const homeFolder = normalizePath(homePath);
  if (!homeFolder) {
    return shownPath;
  }
  const pathKey = toKey(shownPath);
  const homeKey = toKey(homeFolder);
  return pathKey === homeKey || pathKey.startsWith(`${homeKey}/`) ? `~${shownPath.slice(homeFolder.length)}` : shownPath;
};
