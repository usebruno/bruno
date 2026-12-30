const path = require('node:path');

const toPathKey = (realPath) => (process.platform === 'win32' ? realPath.toLowerCase() : realPath);

const isSameOrInside = (parentKey, childKey) => {
  const parentPrefix = parentKey.endsWith(path.sep) ? parentKey : `${parentKey}${path.sep}`;
  return childKey === parentKey || childKey.startsWith(parentPrefix);
};

module.exports = {
  toPathKey,
  isSameOrInside
};
