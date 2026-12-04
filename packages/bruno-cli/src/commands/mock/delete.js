const path = require('path');
const readline = require('readline');
const { deleteMockServer } = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../../constants');
const { theme } = require('../../utils/theme');
const { createMockCommandError, exitWithError, resolveMock } = require('../../utils/mock');

const command = 'delete <mock>';
const desc = 'Delete a mock server\'s file';

const builder = (yargs) => {
  return yargs
    .positional('mock', {
      type: 'string',
      description: 'Mock server name, or the path to its .yml file'
    })
    .option('yes', {
      alias: 'y',
      type: 'boolean',
      default: false,
      description: 'Delete without asking for confirmation'
    })
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .option('json', {
      type: 'boolean',
      default: false,
      description: 'Print the result as JSON'
    })
    .example('$0 mock delete orders-api', 'Delete after confirming')
    .example('$0 mock delete orders-api --yes', 'Delete without a prompt, for scripts and CI');
};

const confirm = (question) => new Promise((resolve) => {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  prompt.question(question, (answer) => {
    prompt.close();
    resolve(/^y(es)?$/i.test(answer.trim()));
  });
});

const handler = async (argv) => {
  try {
    const mock = resolveMock(argv.mock, argv.workspacePath);
    const { instance, workspacePath } = mock;
    const file = path.relative(workspacePath, mock.pathname);

    if (!argv.yes) {
      if (!process.stdin.isTTY) {
        throw createMockCommandError('Pass --yes to delete a mock server without a prompt.', EXIT_STATUS.ERROR_GENERIC);
      }
      if (!(await confirm(`Delete mock server "${instance.name}" (${file})? [y/N] `))) {
        console.log(theme.muted('Nothing deleted'));
        return;
      }
    }

    deleteMockServer({ workspacePath, mockServerUid: instance.uid });

    if (argv.json) {
      console.log(JSON.stringify({ name: instance.name, file: mock.pathname, deleted: true }, null, 2));
      return;
    }
    console.log(theme.success(`Deleted mock server "${instance.name}" (${file})`));
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
