const path = require('path');

const findReportPathConflict = (formats) => {
  const destinations = new Map();
  for (const [format, outputPath] of Object.entries(formats)) {
    if (!outputPath) continue;

    const resolvedPath = path.resolve(outputPath);
    const firstFormat = destinations.get(resolvedPath);
    if (firstFormat !== undefined) {
      return { firstFormat, secondFormat: format, outputPath: resolvedPath };
    }
    destinations.set(resolvedPath, format);
  }
  return null;
};

module.exports = { findReportPathConflict };
