const mime = require('mime-types');

const getResponseFileNameFromContentType = (contentType) => {
  const extension = mime.extension(contentType);
  if (extension) {
    return `response.${extension}`;
  }

  // Vendor and problem detail types may have a JSON suffix but no registered extension.
  const mediaType = typeof contentType === 'string' ? contentType.split(';', 1)[0].trim().toLowerCase() : '';
  return mediaType.endsWith('+json') ? 'response.json' : 'response.txt';
};

module.exports = { getResponseFileNameFromContentType };
