import { uuid, formatResponse } from 'utils/common';
import { getExampleBodyType } from 'utils/responseBodyProcessor';
import { detectContentTypeFromBase64 } from 'utils/response';

export const createResponseExample = (response, name, description = '') => {
  const headersArray
    = response.headers && typeof response.headers === 'object'
      ? Object.entries(response.headers).map(([name, value]) => ({
          name,
          value,
          enabled: true
        }))
      : [];

  const contentTypeHeader = headersArray.find((header) => header.name?.toLowerCase() === 'content-type');
  const contentType = contentTypeHeader?.value?.toLowerCase() || '';
  const sniffedMime = detectContentTypeFromBase64(response.dataBuffer);
  const bodyType = getExampleBodyType(contentType, sniffedMime);

  const content
    = bodyType === 'binary' ? response.dataBuffer : formatResponse(response.data, response.dataBuffer, bodyType);

  return {
    uid: uuid(),
    name,
    description,
    status: response.status || 200,
    headers: headersArray,
    body: {
      type: bodyType,
      content
    }
  };
};
