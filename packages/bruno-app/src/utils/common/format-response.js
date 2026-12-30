// Kept out of the utils/common barrel (index.js) so modules that import from it at startup
// don't pull in prettier, JSONPath and the other formatters only needed to render a response.
import prettierFormat from 'prettier/standalone';
import parserBabel from 'prettier/parser-babel';
import fastJsonFormat from 'fast-json-format';
import { JSONPath } from 'jsonpath-plus';
import xmlFormat from 'xml-formatter';
import { safeStringifyJSON, safeParseXML, formatHexView, isHexFormat } from 'utils/common';

// Simple HTML formatter that indents HTML properly
function prettifyHtmlString(htmlString) {
  if (typeof htmlString !== 'string') return htmlString;

  try {
    // Use xml-formatter which works well for HTML
    return xmlFormat(htmlString, {
      collapseContent: true,
      lineSeparator: '\n',
      whiteSpaceAtEndOfSelfClosingTag: true
    });
  } catch (error) {
    console.log('error formatting html data!');
    console.error(error);
    // Fallback: return original string if formatting fails
    return htmlString;
  }
}

// Simple JavaScript formatter that uses prettier
function prettifyJavaScriptString(jsString) {
  if (typeof jsString !== 'string') return jsString;

  try {
    return prettierFormat.format(jsString, {
      parser: 'babel',
      plugins: [parserBabel],
      semi: true,
      singleQuote: true,
      tabWidth: 2,
      trailingComma: 'none',
      printWidth: 120
    });
  } catch (error) {
    // If prettier fails, return the original string
    return jsString;
  }
}

// Memory threshold to prevent crashes when decoding large buffers
const LARGE_BUFFER_THRESHOLD = 50 * 1024 * 1024; // 50 MB

const applyJSONPathFilter = (data, filter) => {
  try {
    return JSONPath({ path: filter, json: data });
  } catch (e) {
    console.warn('Could not apply JSONPath filter:', e.message);
    return data;
  }
};

export const formatResponse = (data, dataBufferString, mode, filter, bufferThreshold = LARGE_BUFFER_THRESHOLD) => {
  if (data === undefined || !dataBufferString || !mode) {
    return '';
  }

  let dataBuffer, rawData = '', isVeryLargeResponse = false;
  try {
    dataBuffer = Buffer.from(dataBufferString, 'base64');
    isVeryLargeResponse = dataBuffer.length > bufferThreshold;
    if (!isVeryLargeResponse) {
      rawData = dataBuffer.toString();
    }
  } catch (error) {
    console.warn('Failed to calculate buffer size:', error);
  }

  if (mode.includes('json')) {
    try {
      if (filter) {
        return safeStringifyJSON(applyJSONPathFilter(data, filter), true);
      }
    } catch (error) { }

    if (isVeryLargeResponse) {
      const isBodyText = typeof data === 'string' && Buffer.from(data).equals(dataBuffer);
      return isBodyText ? data : safeStringifyJSON(data, false);
    }

    try {
      return fastJsonFormat(rawData);
    } catch (error) { }

    if (typeof data === 'string') {
      return data;
    }
    // Try to stringify the data, fallback to String conversion if needed
    const stringified = safeStringifyJSON(data, false);
    return typeof stringified === 'string' ? stringified : String(data);
  }

  if (mode.includes('xml')) {
    if (isVeryLargeResponse) {
      return typeof data === 'string' ? data : safeStringifyJSON(data, false);
    }

    const parsed = safeParseXML(data, { collapseContent: true });
    if (typeof parsed === 'string') {
      return parsed;
    }
    return safeStringifyJSON(parsed, true);
  }

  if (mode.includes('html')) {
    if (isVeryLargeResponse) {
      if (typeof data === 'string') {
        return data;
      }
      if (data === null || data === undefined) {
        return String(data);
      }
      if (typeof data === 'object') {
        return safeStringifyJSON(data, false);
      }
      return String(data);
    }

    // Get HTML string from rawData
    const htmlString = rawData;
    // Prettify HTML
    try {
      return prettifyHtmlString(htmlString);
    } catch (error) {
      return htmlString;
    }
  }

  if (mode.includes('javascript')) {
    if (isVeryLargeResponse) {
      if (typeof data === 'string') {
        return data;
      }
      if (data === null || data === undefined) {
        return String(data);
      }
      if (typeof data === 'object') {
        return safeStringifyJSON(data, false);
      }
      return String(data);
    }

    // Get JavaScript string from rawData
    const jsString = rawData;

    // Prettify JavaScript
    try {
      return prettifyJavaScriptString(jsString);
    } catch (error) {
      return jsString;
    }
  }

  // Handle hex format - return hex representation
  if (mode.includes('hex')) {
    // Check if data is already in hex format
    if (typeof data === 'string' && isHexFormat(data)) {
      // Data is already in hex format, return it as-is
      return data;
    }

    // Data is not in hex format, encode it to hex
    try {
      const dataBuffer = Buffer.from(dataBufferString, 'base64');
      const hexView = formatHexView(dataBuffer);
      return hexView;
    } catch (error) {
      // If buffer conversion fails, try to encode the string data directly
      if (typeof data === 'string') {
        try {
          const stringBuffer = Buffer.from(data, 'utf8');
          return formatHexView(stringBuffer);
        } catch (stringError) {
          return '';
        }
      }
      return '';
    }
  }

  // Handle base64 format - return base64 string as-is
  if (mode.includes('base64')) {
    return dataBufferString;
  }

  // Handle raw format - return data as-is without any formatting
  if (mode.includes('text') || mode.includes('raw')) {
    if (isVeryLargeResponse) {
      if (typeof data === 'string') {
        return data;
      }
      if (data === null || data === undefined) {
        return String(data);
      }
      if (typeof data === 'object') {
        return safeStringifyJSON(data, false);
      }
      return String(data);
    }
    // Return the raw decoded buffer data
    return rawData;
  }

  if (typeof data === 'string') {
    return data;
  }

  return safeStringifyJSON(data, !isVeryLargeResponse);
};
