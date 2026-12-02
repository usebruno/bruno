const os = require('node:os');

const getHomePath = () => (process.platform === 'linux' && process.env.SNAP_REAL_HOME) || os.homedir();

module.exports = {
  getHomePath
};
