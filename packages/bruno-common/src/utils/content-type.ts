const splitContentTypeParameters = (contentType: string): string[] => {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < contentType.length; i++) {
    const ch = contentType[i];
    if (ch === '"' && contentType[i - 1] !== '\\') {
      inQuotes = !inQuotes;
    }
    if (ch === ';' && !inQuotes) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  parts.push(current.trim());
  return parts.filter(Boolean);
};

/**
 * Strips any `charset` parameter from a Content-Type header value while preserving
 * the media type and any other parameters (such as `boundary`).
 */
export const stripCharsetFromContentType = (contentType: unknown): string => {
  if (typeof contentType !== 'string') {
    return '';
  }

  const trimmed = contentType.trim();
  if (!trimmed) {
    return '';
  }

  const parts = splitContentTypeParameters(trimmed);
  if (parts.length <= 1) {
    return trimmed;
  }

  const [mediaType, ...params] = parts;
  const remainingParams = params.filter((param) => {
    const equalsIndex = param.indexOf('=');
    const paramName = (equalsIndex >= 0 ? param.slice(0, equalsIndex) : param).trim().toLowerCase();
    return paramName !== 'charset';
  });

  return [mediaType, ...remainingParams].join('; ');
};

/**
 * Returns whether charset should automatically be included in the Content-Type
 * for file/binary request bodies (`true` by default unless explicitly `false`).
 */
export const shouldAddFileContentTypeCharset = (
  settings?: { fileContentTypeCharset?: boolean | null } | null
): boolean => settings?.fileContentTypeCharset !== false;
