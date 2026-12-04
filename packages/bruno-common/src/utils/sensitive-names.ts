const SENSITIVE_NAME_PATTERNS = [
  /api[_-]?key/i,
  /token/i,
  /secret/i,
  /password/i,
  /^authorization$/i,
  /^proxy-authorization$/i,
  /^cookie$/i,
  /^set-cookie$/i
];

const isSensitiveName = (name?: string | null): boolean => {
  if (!name) return false;
  return SENSITIVE_NAME_PATTERNS.some((pattern) => pattern.test(name));
};

export { isSensitiveName };
