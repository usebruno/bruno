import { normalizePath } from 'utils/common/path';
import { toPathKey } from 'providers/ReduxStore/slices/open-collection-modal/collection-paths';

export const tildify = (pathname, homePath) => {
  const shownPath = normalizePath(pathname) || pathname;
  const homeFolder = normalizePath(homePath);
  if (!homeFolder) {
    return shownPath;
  }
  const pathKey = toPathKey(shownPath);
  const homeKey = toPathKey(homeFolder);
  return pathKey === homeKey || pathKey.startsWith(`${homeKey}/`) ? `~${shownPath.slice(homeFolder.length)}` : shownPath;
};
