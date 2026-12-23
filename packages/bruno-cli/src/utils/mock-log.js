const chalk = require('chalk');
const { formatMethod, formatStatusCode, stripControlCharacters } = require('./mock');

const describeMiss = (matchTrace) => {
  if (matchTrace?.failureReason === 'no_rule_match') {
    return 'no response rules matched';
  }
  return 'no route matched';
};

const formatLogEntry = (entry) => {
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

  return parts.filter(Boolean).join('  ');
};

module.exports = { formatLogEntry };
