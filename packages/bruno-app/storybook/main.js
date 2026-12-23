/** @type { import('storybook-react-rsbuild').StorybookConfig } */
const config = {
  stories: ['../src/**/*.mdx', '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: ['@storybook/addon-docs'],
  framework: {
    name: 'storybook-react-rsbuild',
    options: {}
  },
  // Relative asset URLs let the static build run from a sub-path, as GitHub Pages serves it.
  rsbuildFinal: (rsbuildConfig) => ({
    ...rsbuildConfig,
    output: { ...rsbuildConfig.output, assetPrefix: './' }
  })
};

module.exports = config;
