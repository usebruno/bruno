const { isSensitiveName } = require('@usebruno/common').utils;
const { theme } = require('./theme');
const { formatStatusCode } = require('./mock');

const REDACTED = '[redacted]';
const MAX_BODY_LENGTH = 2000;
const DETAIL_INDENT = '    ';

const describeMiss = (matchTrace) => {
  if (matchTrace?.failureReason === 'no_rule_match') {
    return 'no response rules matched';
  }
  return 'no route matched';
};

const redactValue = (value) => {
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entryValue]) => (
      [key, isSensitiveName(key) ? REDACTED : redactValue(entryValue)]
    )));
  }

  return value;
};

const redactBodyText = (text) => {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return `(${text.length} characters of text, not shown)`;
  }
  return parsed && typeof parsed === 'object' ? JSON.stringify(redactValue(parsed)) : text;
};

const formatBody = (body) => {
  const isEmptyObject = body && typeof body === 'object' && !Object.keys(body).length;
  if (body === null || body === undefined || body === '' || isEmptyObject) {
    return null;
  }

  let text;
  try {
    text = typeof body === 'string' ? redactBodyText(body) : JSON.stringify(redactValue(body));
  } catch {
    return '(body not shown: it could not be redacted)';
  }
  return text.length > MAX_BODY_LENGTH ? `${text.slice(0, MAX_BODY_LENGTH)}… (${text.length} characters)` : text;
};

const formatNamedValues = (label, values) => {
  const entries = Object.entries(values || {});
  if (!entries.length) {
    return [];
  }

  return [
    theme.muted(`  ${label}`),
    ...entries.map(([name, value]) => `${DETAIL_INDENT}${name}: ${isSensitiveName(name) ? REDACTED : value}`)
  ];
};

const formatRequestDetails = (request) => {
  if (!request) {
    return [];
  }

  const body = request.body === null && request.bodySize ? `(${request.bodySize} bytes, not shown)` : formatBody(request.body);
  return [
    ...formatNamedValues('headers', request.headers),
    ...formatNamedValues('query', request.query),
    ...(body ? [theme.muted('  body'), `${DETAIL_INDENT}${body}`] : [])
  ];
};

const formatLogEntry = (entry, { verbose = false } = {}) => {
  const parts = [
    theme.muted(new Date(entry.timestamp).toTimeString().slice(0, 8)),
    theme.method(entry.method),
    entry.path,
    formatStatusCode(entry.statusCode),
    entry.matched ? entry.matchedMockResponseName : theme.warning(describeMiss(entry.matchTrace))
  ];

  if (entry.error) {
    parts.push(theme.danger(entry.error));
  }
  parts.push(theme.muted(`${entry.duration}ms`));

  const line = parts.filter(Boolean).join('  ');
  return verbose ? [line, ...formatRequestDetails(entry.request)].join('\n') : line;
};

module.exports = { formatLogEntry };
