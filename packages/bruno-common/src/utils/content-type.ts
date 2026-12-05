const splitContentTypeParameters = (contentType: string): string[] => {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < contentType.length; i++) {
    const ch = contentType[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (inQuotes && ch === '\\') {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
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
 * Strips any `charset` parameter (or only UTF-8 when `onlyUtf8` is true) from a
 * Content-Type header value while preserving the media type and other parameters.
 */
export const stripCharsetFromContentType = (
  contentType: unknown,
  options?: { onlyUtf8?: boolean }
): string => {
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
    if (paramName !== 'charset') {
      return true;
    }
    if (!options?.onlyUtf8) {
      return false;
    }
    const rawValue = equalsIndex >= 0 ? param.slice(equalsIndex + 1).trim() : '';
    const unquotedValue = rawValue.replace(/^"(.*)"$/, '$1').trim().toLowerCase();
    return unquotedValue !== 'utf-8';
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
