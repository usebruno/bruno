const { nodeResolve } = require('@rollup/plugin-node-resolve');
const commonjs = require('@rollup/plugin-commonjs');
const typescript = require('@rollup/plugin-typescript');
const terser = require('@rollup/plugin-terser').default;
const peerDepsExternal = require('rollup-plugin-peer-deps-external');
const { copy } = require('@web/rollup-plugin-copy');
const path = require('path');
const os = require('os');

const packageJson = require('./package.json');

const externalDeps = [
  '@usebruno/common',
  '@usebruno/common/utils',
  '@usebruno/schema',
  '@usebruno/schema-types',
  /@usebruno\/schema-types\/.*/,
  '@opencollection/types',
  /@opencollection\/types\/.*/,
  // Runtime dependencies
  '@babel/parser',
  'lodash',
  'lodash/each',
  'lodash/get',
  'lodash/cloneDeep',
  'lodash/map',
  'lodash/isPlainObject',
  'js-yaml',
  'jscodeshift',
  'markdown-it',
  'mime-types',
  'nanoid',
  'protobufjs/ext/descriptor/index.js',
  'xml2js',
  // Node built-ins
  'path',
  'fs'
];

module.exports = [
  {
    input: 'src/index.js',
    output: {
      dir: path.dirname(packageJson.main),
      format: 'cjs',
      sourcemap: true,
      exports: 'named',
      entryFileNames: 'index.js'
    },
    plugins: [
      peerDepsExternal(),
      nodeResolve({
        extensions: ['.js', '.ts', '.tsx', '.json']
      }),
      commonjs(),
      typescript({
        tsconfig: './tsconfig.json',
        sourceMap: true,
        outDir: path.dirname(packageJson.main)
      }),
      terser({
        maxWorkers: Math.max(1, os.availableParallelism())
      }),
      copy({
        patterns: 'src/workers/scripts/**/*',
        rootDir: '.'
      })
    ],
    external: externalDeps
  },
  {
    input: 'src/index.js',
    output: {
      dir: path.dirname(packageJson.module),
      format: 'esm',
      sourcemap: true,
      exports: 'named',
      entryFileNames: 'index.js'
    },
    plugins: [
      peerDepsExternal(),
      nodeResolve({
        extensions: ['.js', '.ts', '.tsx', '.json']
      }),
      commonjs(),
      typescript({
        tsconfig: './tsconfig.json',
        sourceMap: true,
        outDir: path.dirname(packageJson.module)
      }),
      terser({
        maxWorkers: Math.max(1, os.availableParallelism())
      }),
      copy({
        patterns: 'src/workers/scripts/**/*',
        rootDir: '.'
      })
    ],
    external: externalDeps
  }
];
