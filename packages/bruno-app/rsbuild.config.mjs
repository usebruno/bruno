import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginBabel } from '@rsbuild/plugin-babel';
import { pluginStyledComponents } from '@rsbuild/plugin-styled-components';
import { pluginSass } from '@rsbuild/plugin-sass';
import { pluginNodePolyfill } from '@rsbuild/plugin-node-polyfill';
import { pluginRemoteImages } from './plugins/remote-images/index.mjs';

const require = createRequire(import.meta.url);
const swaggerUiDir = path.dirname(require.resolve('swagger-ui-react'));
const swaggerImmutable = require.resolve('immutable', { paths: [swaggerUiDir] });

const codemirrorUtilsDir = fileURLToPath(new URL('./src/utils/codemirror/', import.meta.url));
const generatedScriptApiManifest = path.join(codemirrorUtilsDir, 'generated', 'script-api-manifest.json');
const hasGeneratedScriptApiManifest = fs.existsSync(generatedScriptApiManifest);
if (!hasGeneratedScriptApiManifest && process.env.NODE_ENV === 'production') {
  throw new Error(`Missing ${generatedScriptApiManifest}. Run \`npm run generate:script-api-manifest\` from the repo root before a production build.`);
}
const scriptApiManifest = hasGeneratedScriptApiManifest
  ? generatedScriptApiManifest
  : path.join(codemirrorUtilsDir, 'script-api-manifest.empty.json');

const remoteImageDomains = (process.env.BRUNO_REMOTE_IMAGE_DOMAINS || 'd3icksk7srk4uh.cloudfront.net')
  .split(',')
  .map((d) => d.trim())
  .filter(Boolean);

export default defineConfig({
  plugins: [
    pluginNodePolyfill(),
    pluginReact(),
    pluginStyledComponents(),
    pluginSass(),
    pluginBabel({
      include: /\.(?:js|jsx|tsx)$/,
      babelLoaderOptions(opts) {
        opts.plugins?.unshift('babel-plugin-react-compiler');
      }
    }),
    pluginRemoteImages({
      domains: remoteImageDomains,
      include: [/\.md$/]
    })
  ],
  source: {
    define: {
      __BRUNO_BENCHMARK__: JSON.stringify(process.env.BRUNO_BENCHMARK === 'true')
    },
    tsconfigPath: './jsconfig.json', // Specifies the path to the JavaScript/TypeScript configuration file,
    exclude: [
      '**/test-utils/**',
      '**/*.test.*',
      '**/*.spec.*'
    ],
  },
  resolve: {
    // swagger-ui-react nests immutable@3 (CJS default export). sass hoists
    // immutable@5 to the repo root, which dropped that default; redux-immutable
    // is also hoisted there, so without this alias it loads v5 and crashes.
    alias: {
      immutable$: swaggerImmutable,
      'script-api-manifest$': scriptApiManifest
    }
  },
  html: {
    title: 'Bruno'
  },
  dev: {
    // Rsbuild compiles dynamic imports on first request in dev by default, which stalls the
    // lazily-loaded panels and modals the first time they open. Build them up front instead.
    lazyCompilation: false
  },
  output: {
    // Resolve chunk, CSS and font URLs relative to the file that references them, so
    // lazily-loaded chunks work under file:// in packaged Electron builds.
    assetPrefix: 'auto'
  },
  tools: {
    rspack: {
      module: {
        rules: [
          // react-player lazy-loads its player implementations (YouTube, Vimeo, HLS, ...)
          // with dynamic import(). Those split chunks fail to load under Electron's
          // file:// protocol, so they stay inlined while the rest of the app is split.
          {
            test: /[\\/]node_modules[\\/]react-player[\\/]/,
            // Rule-level parser options are not keyed by module type (unlike module.parser).
            parser: {
              dynamicImportMode: 'eager'
            }
          }
        ]
      },
      ignoreWarnings: [
        (warning) => warning.message.includes('Critical dependency: the request of a dependency is an expression') && warning?.moduleDescriptor?.name?.includes('flow-parser')
      ],
      // Add externals configuration to exclude Node.js libraries
      externals: {
        // List specific Node.js modules you want to exclude
        // Format: 'module-name': 'commonjs module-name'
        'node:worker_threads': 'commonjs worker_threads',
        // 'path': 'commonjs path'
      },
      optimization: {
        splitChunks: {
          cacheGroups: {
            // CodeMirror's modes/addons/themes + codemirror-graphql are all
            // required upfront (pages/Bruno/index.js) but rarely change —
            // pulling them into their own initial chunk lets the browser
            // fetch it in parallel with the main bundle instead of inflating
            // one monolithic file.
            codemirror: {
              test: /[\\/]node_modules[\\/]codemirror(-.*)?[\\/]/,
              name: 'lib-codemirror',
              chunks: 'all',
              priority: 10
            }
          }
        }
      }
    },
  }
});