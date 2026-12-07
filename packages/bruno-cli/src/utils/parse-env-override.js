const parseEnvOverride = (value) => {
  const separator = value.indexOf('=');
  if (separator <= 0) return null;
  return [value.slice(0, separator), value.slice(separator + 1)];
};

module.exports = { parseEnvOverride };
