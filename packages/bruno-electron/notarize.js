require('dotenv').config({ path: process.env.DOTENV_PATH });
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

// Unsigned builds (CI sets CSC_IDENTITY_AUTO_DISCOVERY=false and
// -c.mac.identity=null) skip electron-builder signing, leaving the stock
// Electron linker signature (`Identifier=Electron`, no sealed resources).
// electron-builder then rewrites the bundle as Poodle, so that seal no
// longer matches the contents and Gatekeeper reports the downloaded app as
// "damaged". Deep-sign ad-hoc here so the seal matches the final bundle.
// An ad-hoc app still gets the normal "unidentified developer" prompt
// instead of the "damaged" dead end.
const adhocSignApp = async function (appPath) {
  const entitlementsPath = path.join(__dirname, 'resources', 'entitlements.mac.plist');
  console.log(`Ad-hoc signing ${appPath}`);
  await execFileAsync('codesign', [
    '--force',
    '--deep',
    '--timestamp=none',
    '--options',
    'runtime',
    '--sign',
    '-',
    '--entitlements',
    entitlementsPath,
    appPath
  ]);
  // Fail the build loudly if the seal still does not verify, rather than
  // shipping another "damaged" download.
  await execFileAsync('codesign', ['--verify', '--deep', '--strict', appPath]);
  console.log(`Ad-hoc signature verified for ${appPath}`);
};

const notarizeApp = async function (params) {
  if (process.platform !== 'darwin') {
    return;
  }

  const appPath = path.join(params.appOutDir, `${params.packager.appInfo.productFilename}.app`);
  if (!fs.existsSync(appPath)) {
    console.error(`Cannot find application at: ${appPath}`);
    return;
  }

  // Local/CI builds are unsigned and have no notarization credentials.
  // Skip notarization, but ad-hoc sign so the app can actually open.
  if (
    process.env.CSC_IDENTITY_AUTO_DISCOVERY === 'false'
    || !process.env.APPLE_ID
    || !process.env.APPLE_ID_PASSWORD
  ) {
    console.log('Skipping notarization: unsigned build');
    await adhocSignApp(appPath);
    return;
  }

  const appId = 'com.usebruno.app';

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
