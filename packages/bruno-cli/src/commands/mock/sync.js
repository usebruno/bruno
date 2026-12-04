const { isEqual } = require('lodash');
const { parseMockServer, stringifyMockServer } = require('@usebruno/filestore');
const { syncMockResponsesFromExamples, syncMockResponsesFromSpec } = require('@usebruno/common').utils;
const { setMockServerResponses } = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../../constants');
const { theme } = require('../../utils/theme');
const { createMockCommandError, exitWithError, resolveMock } = require('../../utils/mock');
const { readCollectionExamples, readSpecResponses, registerWorkspaceSpec } = require('../../utils/mock-source');

const command = 'sync <mock>';
const desc = 'Rebuild a mock server\'s routes from its collection or OpenAPI spec';

const builder = (yargs) => {
  return yargs
    .positional('mock', {
      type: 'string',
      description: 'Mock server name, or the path to its .yml file'
    })
    .option('dry-run', {
      type: 'boolean',
      default: false,
      description: 'Show what would change without writing the mock file'
    })
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .option('json', {
      type: 'boolean',
      default: false,
      description: 'Print the changes as JSON'
    })
    .example('$0 mock sync orders-api', 'Update the routes from the mock\'s collection or spec')
    .example('$0 mock sync orders-api --dry-run', 'Preview the changes');
};

const buildSyncedResponses = (mock) => {
  const { instance, responses } = mock;

  if (instance.sourceType === 'collection') {
    const { exampleEntries } = readCollectionExamples(instance.collectionPathname);
    return { responses: syncMockResponsesFromExamples(responses, exampleEntries) };
  }

  if (instance.sourceType === 'spec') {
    const { spec, responses: specResponses } = readSpecResponses(instance.specPath);
    return { responses: syncMockResponsesFromSpec(responses, specResponses), spec };
  }

  throw createMockCommandError(
    `Mock server "${instance.name}" was created empty, so it has no collection or spec to sync from`,
    EXIT_STATUS.ERROR_GENERIC
  );
};

const normalizeRoutes = (routes) => (
  parseMockServer(stringifyMockServer({ name: 'sync', routes }, { format: 'yml' }), { format: 'yml' }).routes
);

const summarizeChanges = (currentResponses, nextResponses) => {
  const currentByUid = new Map(currentResponses.map((response) => [response.uid, response]));
  const normalizedNext = normalizeRoutes(nextResponses);
  const normalizedCurrent = new Map(normalizeRoutes(currentResponses).map((route, index) => [currentResponses[index].uid, route]));
  const added = [];
  const updated = [];

  nextResponses.forEach((response, index) => {
    if (!currentByUid.has(response.uid)) {
      added.push(response.name);
    } else if (!isEqual(normalizedCurrent.get(response.uid), normalizedNext[index])) {
      updated.push(response.name);
    }
  });

  return { added, updated, unchanged: currentResponses.length - updated.length };
};

const printNames = (label, names, color) => {
  if (!names.length) {
    return;
  }
  console.log(color(`${label} (${names.length})`));
  names.forEach((name) => console.log(`  ${name}`));
};

const handler = (argv) => {
  try {
    const mock = resolveMock(argv.mock, argv.workspacePath);
    const { instance, workspacePath } = mock;
    const { responses: nextResponses, spec } = buildSyncedResponses(mock);
    const changes = summarizeChanges(mock.responses, nextResponses);

    let registeredSpec = null;
    if (!argv.dryRun) {
      setMockServerResponses({ workspacePath, mockServerUid: instance.uid }, nextResponses);
      if (spec) {
        registeredSpec = registerWorkspaceSpec(workspacePath, instance.specPath, spec);
      }
    }

    if (argv.json) {
      console.log(JSON.stringify({ name: instance.name, dryRun: argv.dryRun, ...changes }, null, 2));
      return;
    }

    const verb = argv.dryRun ? 'would change' : 'synced';
    console.log(theme.strong(`Mock server "${instance.name}" ${verb}: ${changes.added.length} added, ${changes.updated.length} updated, ${changes.unchanged} unchanged`));
    printNames('Added', changes.added, theme.success);
    printNames('Updated', changes.updated, theme.warning);
    if (registeredSpec) {
      console.log(`Added the spec to workspace.yml specs as "${registeredSpec.name}"`);
    }
    if (argv.dryRun) {
      console.log(theme.muted('Dry run: the mock file was not changed'));
    }
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
