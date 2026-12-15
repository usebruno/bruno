require('dotenv').config({ path: process.env.DOTENV_PATH });
const fs = require('fs');
const path = require('path');

const notarizeApp = async function (params) {
  if (process.platform !== 'darwin') {
    return;
  }

  // Local builds are unsigned and have no notarization credentials.
  // Skip the hook so electron-builder doesn't try to notarize an adhoc-signed app.
  if (
    process.env.CSC_IDENTITY_AUTO_DISCOVERY === 'false'
    || !process.env.APPLE_ID
    || !process.env.APPLE_ID_PASSWORD
  ) {
    console.log('Skipping notarization: unsigned local build');
    return;
  }

  let appId = 'com.usebruno.app';

  let appPath = path.join(params.appOutDir, `${params.packager.appInfo.productFilename}.app`);
  if (!fs.existsSync(appPath)) {
    console.error(`Cannot find application at: ${appPath}`);
    return;
  }

  console.log(`Notarizing ${appId} found at ${appPath} using Apple ID ${process.env.APPLE_ID}`);
  const teamId = 'W7LPPWA48L';
  try {
    // @electron/notarize is ESM-only
    const { notarize } = await import('@electron/notarize');
    await notarize({
      appPath: appPath,
      appleId: process.env.APPLE_ID,
      appleIdPassword: process.env.APPLE_ID_PASSWORD,
      teamId: teamId
    });
  } catch (error) {
    console.error(error);
  }

  console.log(`Done notarizing ${appPath}`);
};

module.exports = notarizeApp;
