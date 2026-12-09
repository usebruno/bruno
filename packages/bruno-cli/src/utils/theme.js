const chalk = require('chalk');

const THEME_PALETTE = {
  RED: '#ce4f3b',
  ORANGE: '#c67a10',
  GREEN: '#2e8a54',
  TEAL: '#2e8a87',
  CYAN: '#3089a6',
  PURPLE: '#8d43b1',
  ACCENT: '#b96f1d'
};

const THEME = {
  methods: {
    GET: THEME_PALETTE.GREEN,
    POST: THEME_PALETTE.PURPLE,
    PUT: THEME_PALETTE.ORANGE,
    PATCH: THEME_PALETTE.PURPLE,
    DELETE: THEME_PALETTE.RED,
    OPTIONS: THEME_PALETTE.TEAL,
    HEAD: THEME_PALETTE.CYAN
  },
  success: THEME_PALETTE.GREEN,
  warning: THEME_PALETTE.ORANGE,
  danger: THEME_PALETTE.RED,
  accent: THEME_PALETTE.ACCENT,
  value: THEME_PALETTE.CYAN
};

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
