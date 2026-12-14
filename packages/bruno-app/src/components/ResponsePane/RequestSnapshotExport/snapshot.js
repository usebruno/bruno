import { formatDuration, formatSize } from 'utils/common';
import statusCodePhraseMap from '../StatusCode/get-status-code-phrase';

export const MAX_BODY_CHARS = 6000;
export const MAX_BODY_LINES = 100;

const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|api[_-]?key|access[_-]?key|authorization|client[_-]?secret)/i;

export const truncateBodyText = (text) => {
  const lines = text.split('\n');
  if (text.length <= MAX_BODY_CHARS && lines.length <= MAX_BODY_LINES) {
    return { text, truncated: false, remainingChars: 0 };
  }

  let shown = lines.slice(0, MAX_BODY_LINES).join('\n');
  if (shown.length > MAX_BODY_CHARS) {
    shown = shown.slice(0, MAX_BODY_CHARS);
  }

  return {
    text: shown,
    truncated: true,
    remainingChars: Math.max(text.length - shown.length, 0)
  };
};

const isBufferLike = (value) => value && typeof value === 'object' && value.type === 'Buffer' && Array.isArray(value.data);

const prettyJson = (value) => {
  try {
    return { text: JSON.stringify(value, null, 2), isJson: true };
  } catch (error) {
    return { text: String(value), isJson: false };
  }
};

const formatValue = (value) => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return prettyJson(JSON.parse(trimmed));
      } catch (error) {
        return { text: value, isJson: false };
      }
    }
    return { text: value, isJson: false };
  }

  if (value && typeof value === 'object') {
    return prettyJson(value);
  }

  return { text: String(value), isJson: false };
};

const toBodySection = ({ text, isJson = false, placeholder = false }) => {
  if (placeholder) {
    return { text, isJson: false, placeholder: true, truncated: false, remainingChars: 0 };
  }
  return { ...truncateBodyText(text), isJson, placeholder: false };
};

const getHeaderValue = (headers, name) => {
  if (!headers || typeof headers !== 'object') return null;
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name);
  return entry ? entry[1] : null;
};

const isTextualContentType = (contentType) => {
  if (!contentType) return true;
  return /(json|xml|html|text|javascript|ecmascript|x-www-form-urlencoded|graphql|yaml|yml|csv|svg|charset)/i.test(contentType);
};

const getBufferSize = (dataBuffer) => {
  if (!dataBuffer || typeof Buffer === 'undefined') return 0;
  try {
    return Buffer.from(dataBuffer, 'base64').length;
  } catch (error) {
    return 0;
  }
};

export const normalizeRequestBody = (item) => {
  const value = item?.requestSent?.data;

  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (isBufferLike(value)) {
    return toBodySection({ text: `(binary request body, ${value.data.length.toLocaleString()} bytes)`, placeholder: true });
  }

  const formatted = formatValue(value);
  if (!formatted.text.trim()) {
    return null;
  }

  return toBodySection(formatted);
};

export const normalizeResponseBody = (item) => {
  const response = item?.response || {};
  const { data, dataBuffer, error } = response;
  const size = typeof response.size === 'number' ? response.size : getBufferSize(dataBuffer);

  if (error && (data === null || data === undefined || data === '') && !dataBuffer) {
    return toBodySection({ text: '(no response body)', placeholder: true });
  }

  const contentType = getHeaderValue(response.headers, 'content-type');
  if (dataBuffer && contentType && !isTextualContentType(contentType)) {
    return toBodySection({ text: `(binary content, ${size.toLocaleString()} bytes)`, placeholder: true });
  }

  if (data === null || data === undefined || data === '') {
    return toBodySection({ text: '(empty)', placeholder: true });
  }

  if (isBufferLike(data)) {
    return toBodySection({ text: `(binary content, ${data.data.length.toLocaleString()} bytes)`, placeholder: true });
  }

  return toBodySection(formatValue(data));
};

const getUrlParamKeys = (url) => {
  const keys = [];
  try {
    const parsed = new URL(url);
    keys.push(...parsed.searchParams.keys());
    if (parsed.hash && parsed.hash.includes('=')) {
      keys.push(...new URLSearchParams(parsed.hash.slice(1)).keys());
    }
  } catch (error) {
    const regex = /[?&#]([^=&]+)=/g;
    let match;
    while ((match = regex.exec(url || '')) !== null) {
      keys.push(match[1]);
    }
  }
  return keys;
};

const getBodyKeys = (text) => {
  const keys = [];
  if (!text) return keys;

  const jsonKeyRegex = /"([^"]+)"\s*:/g;
  let match;
  while ((match = jsonKeyRegex.exec(text)) !== null) {
    keys.push(match[1]);
  }

  const formKeyRegex = /(?:^|\n)\s*([A-Za-z0-9_-]+)\s*=/g;
  while ((match = formKeyRegex.exec(text)) !== null) {
    keys.push(match[1]);
  }

  return keys;
};

export const hasSensitiveValues = ({ url = '', requestBodyText = '', responseBodyText = '' } = {}) => {
  const keys = [
    ...getUrlParamKeys(url),
    ...getBodyKeys(requestBodyText),
    ...getBodyKeys(responseBodyText)
  ];
  return keys.some((key) => SENSITIVE_KEY_PATTERN.test(key));
};

export const tokenizeJson = (text) => {
  const tokens = [];
  const regex = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: text.slice(lastIndex, match.index), type: 'plain' });
    }

    if (match[1] !== undefined) {
      tokens.push({ text: match[1], type: match[2] !== undefined ? 'key' : 'string' });
      if (match[2] !== undefined) {
        tokens.push({ text: match[2], type: 'plain' });
      }
    } else if (match[3] !== undefined) {
      tokens.push({ text: match[3], type: 'number' });
    } else if (match[4] !== undefined) {
      tokens.push({ text: match[4], type: 'boolean' });
    } else if (match[5] !== undefined) {
      tokens.push({ text: match[5], type: 'null' });
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ text: text.slice(lastIndex), type: 'plain' });
  }

  return tokens;
};

const pad2 = (value) => String(value).padStart(2, '0');

export const buildSnapshotFilename = ({ method = '', status = null } = {}, date = new Date()) => {
  const safeMethod = String(method).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'request';
  const safeStatus = typeof status === 'number' ? status : 'error';
  const stamp = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
  return `bruno-snapshot-${safeMethod}-${safeStatus}-${stamp}.png`;
};

export const buildRequestSnapshot = (item) => {
  const requestSent = item?.requestSent || {};
  const draftRequest = item?.draft?.request || {};
  const request = item?.request || {};
  const response = item?.response || {};

  const method = (requestSent.method || draftRequest.method || request.method || 'GET').toUpperCase();
  const url = requestSent.url || draftRequest.url || request.url || '';
  const status = typeof response.status === 'number' ? response.status : null;
  const statusText = response.statusText || (status !== null ? statusCodePhraseMap[status] : '') || '';
  const size = typeof response.size === 'number' ? response.size : (response.dataBuffer ? getBufferSize(response.dataBuffer) : null);

  const requestBody = normalizeRequestBody(item);
  const responseBody = normalizeResponseBody(item);

  return {
    method,
    url,
    status,
    statusText,
    durationLabel: typeof response.duration === 'number' ? formatDuration(response.duration) : '',
    sizeLabel: typeof size === 'number' ? formatSize(size, 2) : '',
    requestBody,
    responseBody,
    hasSensitiveValues: hasSensitiveValues({
      url,
      requestBodyText: requestBody && !requestBody.placeholder ? requestBody.text : '',
      responseBodyText: responseBody && !responseBody.placeholder ? responseBody.text : ''
    })
  };
};
