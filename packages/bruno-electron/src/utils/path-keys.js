const path = require('node:path');

const toPathKey = (realPath) => (process.platform === 'win32' ? realPath.toLowerCase() : realPath);

const toResolvedPathKey = (folderPath) => toPathKey(path.resolve(folderPath));

const isAbsolutePath = (value) => typeof value === 'string' && path.isAbsolute(value);

const isSameOrInside = (parentKey, childKey) => {
  const parentPrefix = parentKey.endsWith(path.sep) ? parentKey : `${parentKey}${path.sep}`;
  return childKey === parentKey || childKey.startsWith(parentPrefix);
};

module.exports = {
  toPathKey,
  toResolvedPathKey,
  isAbsolutePath,
  isSameOrInside
};
