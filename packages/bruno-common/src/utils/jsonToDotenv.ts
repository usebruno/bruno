export interface DotenvVariable {
  name: string;
  value?: string;
}

/**
 * Quoting strategy based on dotenv parser behavior:
 * - Unquoted: preserves \, ", ' literally. Only # is problematic (starts comment).
 * - Single-quoted: everything is literal. Cannot contain single quotes.
 * - Double-quoted: only \n and \r are expanded. Everything else is literal.
 *
 * Therefore:
 * - Values with actual newlines/carriage returns → double-quote + escape \n/\r
 * - Values with # but no ' → single-quote (literal)
 * - Values with # and ' → backtick-quote or double-quote fallback
 * - Values with leading/trailing whitespace → quote to prevent trimming
 * - Everything else → unquoted (preserves \, ", ' as-is)
 */
export const serializeDotenvValue = (value: string): string => {
  // Values with actual newlines or carriage returns must use double quotes
  // since dotenv expands \n and \r only in double-quoted values
  if (value.includes('\n') || value.includes('\r')) {
    const escapedValue = value.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
    return `"${escapedValue}"`;
  }

  // Hash (#) starts a comment in unquoted values and leading/trailing whitespace is trimmed
  const hasHash = value.includes('#');
  if (!hasHash && value === value.trim()) {
    return value;
  }

  // Prefer single quotes (fully literal), then backtick quotes (supports both ' and ")
  if (!value.includes('\'')) {
    return `'${value}'`;
  }
  if (!value.includes('`')) {
    return `\`${value}\``;
  }

  // Fallback to double quotes (escape " when hash forced quoting)
  if (hasHash) {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return `"${value}"`;
};

/**
 * Serializes an array of environment variables to .env file format.
 *
 * This is the inverse of dotenvToJson - it converts a variables array
 * back to .env file content that can be parsed by the dotenv package.
 */
export const jsonToDotenv = (variables: DotenvVariable[]): string => {
  if (!Array.isArray(variables)) {
    return '';
  }

  return variables
    .filter((v) => v.name && v.name.trim() !== '')
    .map((v) => `${v.name}=${serializeDotenvValue(v.value || '')}`)
    .join('\n');
};
