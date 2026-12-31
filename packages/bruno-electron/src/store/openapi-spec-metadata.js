const fs = require('fs');
const fsExtra = require('fs-extra');
const path = require('path');
const { app } = require('electron');

/**
 * Get the directory where OpenAPI spec files are stored in AppData.
 */
const getSpecsDir = () => path.join(app.getPath('userData'), 'specs');

/**
 * Load the spec metadata file from AppData.
 * Returns an object mapping collectionPath → array of spec entries ({ filename, sourceUrl } plus the approval fields).
 */
const loadSpecMetadata = () => {
  const metadataPath = path.join(getSpecsDir(), 'metadata.json');
  try {
    if (fs.existsSync(metadataPath)) {
      return JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    }
  } catch {
    // ignore parse errors, return empty
  }
  return {};
};

/**
 * Save the spec metadata file to AppData.
 */
const saveSpecMetadata = (metadata) => {
  const specsDir = getSpecsDir();
  fsExtra.ensureDirSync(specsDir);
  const metadataPath = path.join(specsDir, 'metadata.json');
  const tmpPath = metadataPath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(metadata, null, 2), 'utf8');
  fs.renameSync(tmpPath, metadataPath);
};

module.exports = {
  getSpecsDir,
  loadSpecMetadata,
  saveSpecMetadata
};
