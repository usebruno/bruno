// The values match the OpenCollection schema: written to collection files, bruno.json and the app
// preferences, and passed to the CLI's --http-version. Quote "1.1" and "2" in YAML so they stay strings.
export const HttpVersionMode = {
  Auto: 'auto',
  Http1: '1.1',
  Http2: '2'
} as const;
export type HttpVersionMode = (typeof HttpVersionMode)[keyof typeof HttpVersionMode];

/**
 * The app/collection level setting: the three modes plus `inherit`
 */
export const HttpVersionSetting = {
  ...HttpVersionMode,
  Inherit: 'inherit'
} as const;
export type HttpVersionSetting = (typeof HttpVersionSetting)[keyof typeof HttpVersionSetting];

export const HTTP_VERSION_MODES = Object.values(HttpVersionMode) as HttpVersionMode[];
export const HTTP_VERSION_SETTINGS = Object.values(HttpVersionSetting) as HttpVersionSetting[];

export const isHttpVersionMode = (value: unknown): value is HttpVersionMode =>
  typeof value === 'string' && (HTTP_VERSION_MODES as string[]).includes(value);

export const isHttpVersionSetting = (value: unknown): value is HttpVersionSetting =>
  typeof value === 'string' && (HTTP_VERSION_SETTINGS as string[]).includes(value);

// Other spellings of a version that a file or a person may use: an unquoted YAML number (1.1, 2),
// "2.0", or the names used before the values matched the OpenCollection schema.
const HTTP_VERSION_ALIASES: Record<string, HttpVersionMode> = {
  '2.0': HttpVersionMode.Http2,
  'http1': HttpVersionMode.Http1,
  'http2': HttpVersionMode.Http2
};

/**
 * Reads an HTTP version as written by a person or an older file. Returns the mode, or undefined
 * when the value is not a known version ('inherit', empty, unknown).
 */
export const normalizeHttpVersion = (value: unknown): HttpVersionMode | undefined => {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string') return undefined;
  if (isHttpVersionMode(text)) return text;
  return HTTP_VERSION_ALIASES[text];
};
