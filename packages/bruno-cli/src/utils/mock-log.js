const { REDACTED_VALUE, isSensitiveName } = require('@usebruno/mock-server');
const chalk = require('chalk');
const { formatMethod, formatStatusCode, stripControlCharacters } = require('./mock');

const MAX_BODY_LENGTH = 2000;
const DETAIL_INDENT = '    ';
const MAX_REDACT_DEPTH = 50;
const TOO_DEEP = '[too deep]';

const describeMiss = (matchTrace) => {
  if (matchTrace?.failureReason === 'no_rule_match') {
    return 'no response rules matched';
  }
  return 'no route matched';
};

// Credentials can ride inside URL strings, e.g. a Referer of https://user:pass@host/cb?access_token=...
const redactUrlCredentials = (text) => {
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) {
    return text;
  }
  return text
    .replace(/^([a-z][a-z\d+.-]*:\/\/)[^/?#@]*@/i, `$1${REDACTED_VALUE}@`)
    .replace(/([?&])([^=&#]+)=([^&#]*)/g, (match, separator, name) => (
      isSensitiveName(name) ? `${separator}${name}=${REDACTED_VALUE}` : match
    ));
};

const redactValue = (value, depth = 0) => {
  if (typeof value === 'string') {
    return redactUrlCredentials(value);
  }

  if (value && typeof value === 'object' && depth >= MAX_REDACT_DEPTH) {
    return TOO_DEEP;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entryValue]) => (
      [key, isSensitiveName(key) ? REDACTED_VALUE : redactValue(entryValue, depth + 1)]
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
  return JSON.stringify(redactValue(parsed));
};

const formatBody = (body) => {
  const isEmptyObject = body && typeof body === 'object' && !Object.keys(body).length;
  if (body === null || body === undefined || body === '' || isEmptyObject) {
    return null;
  }

  const text = stripControlCharacters(typeof body === 'string' ? redactBodyText(body) : JSON.stringify(redactValue(body)));
  return text.length > MAX_BODY_LENGTH ? `${text.slice(0, MAX_BODY_LENGTH)}… (${text.length} characters)` : text;
};

const formatLogValue = (value) => stripControlCharacters(
  typeof value === 'string' ? redactValue(value) : JSON.stringify(redactValue(value)) ?? ''
);

const formatNamedValues = (label, values) => {
  const entries = Object.entries(values || {});
  if (!entries.length) {
    return [];
  }

  return [
    chalk.dim(`  ${label}`),
    ...entries.map(([name, value]) => `${DETAIL_INDENT}${stripControlCharacters(name)}: ${isSensitiveName(name) ? REDACTED_VALUE : formatLogValue(value)}`)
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
    ...(body ? [chalk.dim('  body'), `${DETAIL_INDENT}${body}`] : [])
  ];
};

const formatLogEntry = (entry, { verbose = false } = {}) => {
  const parts = [
    chalk.dim(new Date(entry.timestamp).toTimeString().slice(0, 8)),
    formatMethod(entry.method),
    entry.path,
    formatStatusCode(entry.statusCode),
    entry.matched ? stripControlCharacters(entry.matchedMockResponseName ?? '') : chalk.yellow(describeMiss(entry.matchTrace))
  ];

  if (entry.error) {
    parts.push(chalk.red(stripControlCharacters(entry.error)));
  }
  parts.push(chalk.dim(`${entry.duration}ms`));

  const line = parts.filter(Boolean).join('  ');
  return verbose ? [line, ...formatRequestDetails(entry.request)].join('\n') : line;
};

module.exports = { formatLogEntry };
