const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: process.env.DOTENV_PATH });

const isBenchmark = process.env.BRUNO_BENCHMARK === 'true';

const config = {
  appId: 'com.usebruno.app',
  productName: isBenchmark ? 'Bruno Benchmark' : 'Bruno',
  extraMetadata: {
    brunoBuild: {
      benchmark: isBenchmark,
      builtAt: new Date().toISOString()
    }
  },
  electronVersion: '43.8.4',
  directories: {
    buildResources: 'resources',
    output: 'out'
  },
  extraResources: [
    {
      from: 'resources/data/sample-collection.json',
      to: 'data/sample-collection.json'
    }
  ],
  files: ['**/*'],
  // ripgrep is spawned as a child process, which cannot execute from inside app.asar
  asarUnpack: ['**/node_modules/@vscode/ripgrep-universal/bin/**'],
  // Issue #10043: Ensure staged renderer entry exists before and after packaging
  beforePack: async (context) => {
    const appDir = context?.packager?.info?.appDir || context?.appDir || __dirname;
    const webIndexHtml = path.join(appDir, 'web', 'index.html');
    if (!fs.existsSync(webIndexHtml)) {
      throw new Error(`Missing staged Electron renderer entry point at ${webIndexHtml}. Run \`npm run build:web\` and stage \`packages/bruno-electron/web\` before packaging.`);
    }
    const stat = fs.statSync(webIndexHtml);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(`Staged Electron renderer entry point is empty or invalid at ${webIndexHtml}.`);
    }
  },
  afterPack: async (context) => {
    const resourcesDir = context.packager.getResourcesDir(context.appOutDir);
    const isAsar = fs.existsSync(path.join(resourcesDir, 'app.asar'));
    await context.packager.checkFileInPackage(resourcesDir, 'web/index.html', 'Renderer entry file', isAsar, false);
    if (!isAsar) {
      const unpackedIndex = path.join(resourcesDir, 'app', 'web', 'index.html');
      if (fs.statSync(unpackedIndex).size === 0) {
        throw new Error(`Renderer entry file "${unpackedIndex}" is empty.`);
      }
    }
  },
  afterSign: 'notarize.js',
  mac: {
    artifactName: '${name}_${version}_${arch}_${os}.${ext}',
    category: 'public.app-category.developer-tools',
    target: [
      {
        target: 'pkg',
        arch: ['x64', 'arm64']
      },
      {
        target: 'dmg',
        arch: ['x64', 'arm64']
      },
      {
        target: 'zip',
        arch: ['x64', 'arm64']
      }
    ],
    icon: 'resources/icons/mac/icon.icns',
    hardenedRuntime: true,
    identity: 'Anoop MD (W7LPPWA48L)',
    entitlements: 'resources/entitlements.mac.plist',
    entitlementsInherit: 'resources/entitlements.mac.plist',
    notarize: false,
    requirements: 'resources/app-requirements.txt',
    protocols: [
      {
        name: 'Bruno',
        schemes: [
          'bruno'
        ]
      }
    ]
  },
  linux: {
    artifactName: '${name}_${version}_${arch}_${os}.${ext}',
    icon: 'resources/icons/png',
    target: [
      {
        target: 'AppImage',
        arch: ['x64', 'arm64']
      },
      {
        target: 'deb',
        arch: ['x64', 'arm64']
      },
      {
        target: 'rpm',
        arch: ['x64', 'arm64']
      }
    ],
    protocols: [
      {
        name: 'Bruno',
        schemes: ['bruno']
      }
    ],
    category: 'Development',
    desktop: {
      entry: {
        MimeType: 'x-scheme-handler/bruno;'
      }
    }
  },
  deb: {
    // Docs: https://www.electron.build/configuration/linux#debian-package-options
    depends: [
      'libgtk-3-0',
      'libnotify4',
      'libnss3',
      'libxss1',
      'libxtst6',
      'xdg-utils',
      'libatspi2.0-0',
      'libuuid1',
      'libsecret-1-0',
      'libasound2' // #1036
    ]
  },
  // Bundle git so Snap/sandbox installs can find it (#5667)
  snap: {
    stagePackages: ['default', 'git'],
    // electron-builder's app part strips usr/bin, so expose git from git-core
    environment: {
      PATH: '$SNAP/usr/lib/git-core:$SNAP/usr/sbin:$SNAP/usr/bin:$SNAP/sbin:$SNAP/bin:$PATH',
      GIT_EXEC_PATH: '$SNAP/usr/lib/git-core'
    }
  },
  win: {
    artifactName: '${name}_${version}_${arch}_win.${ext}',
    icon: 'resources/icons/win/icon.ico',
    target: [
      {
        target: 'nsis',
        arch: ['x64', 'arm64']
      }
    ],
    signtoolOptions: {
      publisherName: 'Bruno Software Inc'
    }
  },
  nsis: {
    include: 'resources/installer.nsh',
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    allowElevation: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true
  },
  pkg: {
    installLocation: '/Applications',
    isRelocatable: false
  }
};

module.exports = config;
