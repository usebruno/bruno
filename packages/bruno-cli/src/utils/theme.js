const chalk = require('chalk');
const { THEME } = require('../constants');

const theme = {
  success: chalk.hex(THEME.success),
  warning: chalk.hex(THEME.warning),
  danger: chalk.hex(THEME.danger),
  accent: chalk.hex(THEME.accent),
  value: chalk.hex(THEME.value),
  strong: chalk.bold,
  muted: chalk.dim,
  method: (method) => (THEME.methods[method] ? chalk.hex(THEME.methods[method])(method) : method)
};

module.exports = { theme };
