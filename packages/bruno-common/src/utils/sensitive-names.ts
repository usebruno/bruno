const SENSITIVE_NAME_PATTERNS = [
  /api[_-]?key/i,
  /token/i,
  /secret/i,
  /passw(or)?d/i,
  /^pwd$/i,
  /private[_-]?key/i,
  /credential/i,
  /signature/i,
  /^sig$/i,
  /^session$/i,
  /sess(ion)?[_-]?(id|key)$/i,
  /jwt/i,
  /client[_-]?assertion/i,
  /^auth$/i,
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
