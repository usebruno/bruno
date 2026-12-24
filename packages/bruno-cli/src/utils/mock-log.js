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

const MAX_TRACE_CELL_LENGTH = 40;
const TRACE_MARKS = {
  used: chalk.green('✓'),
  failed: chalk.red('✗'),
  unused: chalk.dim('·')
};

const truncate = (text) => (text.length > MAX_TRACE_CELL_LENGTH ? `${text.slice(0, MAX_TRACE_CELL_LENGTH - 1)}…` : text);

const formatTraceValue = (value) => {
  if (value === null || value === undefined) {
    return 'nothing';
  }
  return typeof value === 'string' ? `"${formatLogValue(value)}"` : formatLogValue(value);
};

const toConditionCells = (condition) => {
  const hasExpected = condition.expected !== null && condition.expected !== undefined;
  const actual = condition.key && isSensitiveName(condition.key) ? REDACTED_VALUE : formatTraceValue(condition.actual);
  return {
    field: truncate(stripControlCharacters([condition.target, condition.key].filter(Boolean).join(' '))),
    check: truncate(stripControlCharacters(hasExpected ? `${condition.operator} ${formatTraceValue(condition.expected)}` : condition.operator)),
    got: truncate(`got ${actual}`)
  };
};

const getCandidateMark = (candidate) => {
  if (candidate.selected) {
    return TRACE_MARKS.used;
  }
  return candidate.matched ? TRACE_MARKS.unused : TRACE_MARKS.failed;
};

// One row per response, then one per extra condition; columns are padded on plain text so colour codes do not skew them.
const toTraceRows = (candidate) => {
  const name = truncate(stripControlCharacters(candidate.responseName));
  const mark = getCandidateMark(candidate);
  if (!candidate.conditions.length) {
    return [{ mark, name, cells: null }];
  }
  const joiner = candidate.ruleOperator === 'OR' ? '  or' : '  and';
  return candidate.conditions.map((condition, index) => ({
    mark: index === 0 ? mark : ' ',
    name: index === 0 ? name : joiner,
    cells: toConditionCells(condition)
  }));
};

// A route whose responses have no conditions always picks its first one, so there is nothing to explain.
const formatMatchTrace = (trace) => {
  const candidates = (trace?.candidates || []).map((candidate) => ({ ...candidate, conditions: candidate.conditions || [] }));
  if (!candidates.some((candidate) => candidate.conditions.length)) {
    return [];
  }

  const rows = candidates.flatMap(toTraceRows);
  const nameWidth = Math.max(...rows.map((row) => row.name.length));
  const withCells = rows.filter((row) => row.cells);
  const fieldWidth = Math.max(...withCells.map((row) => row.cells.field.length));
  const checkWidth = Math.max(...withCells.map((row) => row.cells.check.length));

  return [
    chalk.dim('  rules'),
    ...rows.map(({ mark, name, cells }) => {
      const columns = cells
        ? `${cells.field.padEnd(fieldWidth)}   ${cells.check.padEnd(checkWidth)}   ${chalk.dim(cells.got)}`
        : chalk.dim('no rules');
      return `${DETAIL_INDENT}${mark}  ${name.padEnd(nameWidth)}   ${columns}`;
    })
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
  return verbose ? [line, ...formatRequestDetails(entry.request), ...formatMatchTrace(entry.matchTrace)].join('\n') : line;
};

module.exports = { formatLogEntry };
