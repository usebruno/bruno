export const DEFAULT_HTTP_ITEM_SETTINGS = {
  encodeUrl: true,
  forwardAuthorizationHeader: false
};

export const SEARCH_LOCATION_KINDS = {
  DEFAULT_LOCATION: 'default-location',
  DOCUMENTS: 'documents',
  WORKSPACE: 'workspace',
  USER: 'user',
  HOME: 'home',
  COMPUTER: 'computer'
} as const;
