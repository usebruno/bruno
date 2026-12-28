export const DEFAULT_HTTP_ITEM_SETTINGS = {
  encodeUrl: true,
  forwardAuthorizationHeader: false
};

export const DEFAULT_MAX_PREVIEW_SIZE_MB = 10;
// TODO (chirag): Need to remove this once response streaming is in place
export const MAX_PREVIEW_SIZE_LIMIT_MB = 500;

export const SEARCH_LOCATION_KINDS = {
  DEFAULT_LOCATION: 'default-location',
  DOCUMENTS: 'documents',
  WORKSPACE: 'workspace',
  USER: 'user',
  HOME: 'home',
  COMPUTER: 'computer'
} as const;

export const GRPC_METHOD_TYPES = {
  UNARY: 'unary',
  CLIENT_STREAMING: 'client-streaming',
  SERVER_STREAMING: 'server-streaming',
  BIDI_STREAMING: 'bidi-streaming'
} as const;

export const MOCK_SERVER_DELAY_MAX_MS = 20000;
export const MOCK_SERVER_TRY_TIMEOUT_MS = 30000;
