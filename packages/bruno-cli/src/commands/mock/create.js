const path = require('path');
const { syncMockResponsesFromExamples } = require('@usebruno/common').utils;
const { mockServer, saveMockServer, setMockServerResponses } = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../../constants');
const { theme } = require('../../utils/theme');
const {
  createMockCommandError,
  exitWithError,
  getMockSource,
  parseDelayOption,
  parsePortNumber,
  resolveWorkspacePath
} = require('../../utils/mock');
const {
  isInsideDirectory,
  isWorkspaceCollection,
  readCollectionExamples,
  readSpecResponses,
  registerWorkspaceSpec
} = require('../../utils/mock-source');

const command = 'create <name>';
const desc = 'Create a mock server from a collection, an OpenAPI spec, or empty';

const DEFAULT_PORT = 4000;

const builder = (yargs) => {
  return yargs
    .positional('name', {
      type: 'string',
      description: 'Name of the new mock server'
    })
    .option('from-collection', {
      type: 'string',
      description: 'Collection folder whose saved examples become the routes'
    })
    .option('from-spec', {
      type: 'string',
      description: 'OpenAPI file whose operations become the routes'
    })
    .option('empty', {
      type: 'boolean',
      description: 'Create a mock server with no routes'
    })
    .option('port', {
      type: 'string',
      description: 'Port to save in the mock file (defaults to the first free port from 4000)'
    })
    .option('delay', {
      type: 'number',
      description: 'Delay every response by this many milliseconds'
    })
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .option('json', {
      type: 'boolean',
      default: false,
      description: 'Print the new mock server as JSON'
    })
    .example('$0 mock create orders-api --from-collection collections/orders', 'Create a mock from a collection\'s examples')
    .example('$0 mock create orders-api --from-spec specs/orders.yml --port 4001', 'Create a mock from an OpenAPI spec on port 4001')
    .example('$0 mock create sandbox --empty', 'Create a mock with no routes');
};

const getSourceOption = (argv) => {
  const sources = [
    argv.fromCollection !== undefined && 'collection',
    argv.fromSpec !== undefined && 'spec',
    argv.empty && 'manual'
  ].filter(Boolean);

  if (sources.length !== 1) {
    throw createMockCommandError('Choose exactly one of --from-collection, --from-spec or --empty.', EXIT_STATUS.ERROR_GENERIC);
  }
  return sources[0];
};

const buildSource = (sourceType, argv) => {
  if (sourceType === 'collection') {
    const { collectionPath, exampleEntries } = readCollectionExamples(argv.fromCollection);
    return {
      instanceFields: { collectionPathname: collectionPath },
      responses: syncMockResponsesFromExamples([], exampleEntries)
    };
  }

  if (sourceType === 'spec') {
    const { specPath, spec, responses } = readSpecResponses(argv.fromSpec);
    return { instanceFields: { specPath }, responses, spec };
  }

  return { instanceFields: {}, responses: [] };
};

const handler = async (argv) => {
  try {
    const sourceType = getSourceOption(argv);
    const portOption = parsePortNumber(argv.port);
    const globalDelay = parseDelayOption(argv.delay) ?? 0;
    const workspacePath = resolveWorkspacePath(argv.workspacePath);
    const source = buildSource(sourceType, argv);
    const port = portOption ?? await mockServer.suggestPort(DEFAULT_PORT);

    let instance;
    try {
      instance = saveMockServer(workspacePath, {
        name: argv.name,
        port,
        globalDelay,
        sourceType,
        ...source.instanceFields
      });
    } catch (error) {
      throw createMockCommandError(error.message, EXIT_STATUS.ERROR_GENERIC);
    }

    const location = { workspacePath, mockServerUid: instance.uid };
    const responses = setMockServerResponses(location, source.responses);

    const notes = [];
    if (sourceType === 'spec') {
      const registered = registerWorkspaceSpec(workspacePath, instance.specPath, source.spec);
      if (registered) {
        notes.push(`Added the spec to workspace.yml specs as "${registered.name}"`);
      }
      if (!isInsideDirectory(workspacePath, instance.specPath)) {
        notes.push(theme.warning('The spec is outside the workspace folder, so teammates and CI won\'t have it'));
      }
    }
    if (sourceType === 'collection' && !isWorkspaceCollection(workspacePath, instance.collectionPathname)) {
      notes.push(theme.warning('The collection isn\'t listed in workspace.yml, so the Bruno app won\'t find it to sync this mock. Add it to the workspace in the app.'));
    }
    if (sourceType === 'collection' && !responses.length) {
      notes.push(theme.warning('The collection has no saved examples, so the mock has no routes yet'));
    }

    const file = path.relative(workspacePath, instance.pathname);

    if (argv.json) {
      console.log(JSON.stringify({
        name: instance.name,
        file: instance.pathname,
        port: instance.port,
        delay: instance.globalDelay,
        source: getMockSource(instance),
        routeCount: responses.length
      }, null, 2));
      notes.forEach((note) => console.error(note));
      return;
    }

    console.log(theme.success(`Created mock server "${instance.name}" with ${responses.length} routes on port ${instance.port}`));
    console.log(theme.muted(`  ${file}`));
    notes.forEach((note) => console.log(note));
    console.log(theme.muted(`Run it with: bru mock run ${path.basename(instance.pathname, '.yml')}`));
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
