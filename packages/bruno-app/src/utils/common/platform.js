import trim from 'lodash/trim';
import platform from 'platform';
import path from './path';
import { getLocalStorageValue, setLocalStorageValue } from './localStorage';

export const isElectron = () => {
  if (!window) {
    return false;
  }

  return window.ipcRenderer ? true : false;
};

export const resolveRequestFilename = (name, extension = 'bru') => {
  return `${trim(name)}.${extension}`;
};

export const getSubdirectoriesFromRoot = (rootPath, pathname) => {
  const relativePath = path.relative(rootPath, pathname);
  if (!relativePath || path.isAbsolute(relativePath)) {
    return [];
  }
  const segments = relativePath.split(path.sep);
  return segments[0] === '..' ? [] : segments;
};

export const isWindowsOS = () => {
  const os = platform.os;
  const osFamily = os.family.toLowerCase();

  return osFamily.includes('windows');
};

export const isMacOS = () => {
  const os = platform.os;
  const osFamily = os.family.toLowerCase();

  return osFamily.includes('os x');
};

export const isLinuxOS = () => {
  const os = platform.os;
  const osFamily = os.family.toLowerCase();

  return osFamily.includes('linux') || osFamily.includes('ubuntu') || osFamily.includes('debian') || osFamily.includes('fedora') || osFamily.includes('centos') || osFamily.includes('arch');
};

export const getPlatformModifierKey = () => {
  return isMacOS() ? '⌘' : 'Ctrl';
};

export const getRevealInFolderLabel = () => {
  if (isMacOS()) return 'Reveal in Finder';
  if (isWindowsOS()) return 'Reveal in File Explorer';
  return 'Reveal in File Manager';
};

export const getAppInstallDate = () => {
  let dateString = getLocalStorageValue('bruno.installedOn', null);

  if (!dateString) {
    dateString = new Date().toISOString();
    setLocalStorageValue('bruno.installedOn', dateString);
  }

  const date = new Date(dateString);
  return date;
};
