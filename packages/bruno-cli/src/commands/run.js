const { closeAllSessions } = require('@usebruno/requests');
const fs = require('fs');
const { setTimeout } = require('node:timers/promises');
const chalk = require('chalk');
const path = require('path');
const { forOwn, cloneDeep } = require('lodash');
const { getRunnerSummary } = require('@usebruno/common/runner');
const { exists, stripExtension, isSafeFileName } = require('../utils/filesystem');
const { runSingleRequest } = require('../runner/run-single-request');
const { isRequestTagsIncluded, HTTP_VERSION_MODES } = require('@usebruno/common');
const makeJUnitOutput = require('../reporters/junit');
const makeHtmlOutput = require('../reporters/html');
const { getOptions } = require('../utils/bru');
const { parseDotEnv } = require('@usebruno/filestore');
const constants = require('../constants');
const Table = require('cli-table3');
const { findItemInCollection, createCollectionJsonFromPathname, getCallStack, getEffectiveTagsByPathname, FORMAT_CONFIG } = require('../utils/collection');
const { hasExecutableTestInScript } = require('../utils/request');
const { createSkippedFileResults } = require('../utils/run');
const { sanitizeResultsForReporter } = require('../utils/sanitize-results');
const { getSystemProxy } = require('@usebruno/requests');
const { loadEnvironmentFromFile } = require('../utils/environment');
const {
  PRINT_RESPONSE_MODES,
  createResponsePrinter,
  redirectConsoleToStderr,
  matchChalkLevelToStderr
} = require('../utils/print-response');
// Whether a file is one `bru run <paths>` selected: one of the paths itself, or inside a selected
// folder (directly, unless the run is recursive)
const isPathSelected = (filePath, selectedPaths, { recursive } = {}) => {
  return selectedPaths.some((selectedPath) => {
    if (filePath === selectedPath) return true;
    const relativePath = path.relative(selectedPath, filePath);
    const isOutside = relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath);
    if (!relativePath || isOutside) return false;
    return recursive || !relativePath.includes(path.sep);
  });
};

const command = 'run [paths...]';
const desc = 'Run one or more requests/folders';

const formatRequestsCellFromSummary = (summary) => {
  const total = summary.totalRequests || 0;
  const passed = summary.passedRequests || 0;
  const failedOrErrored = (summary.failedRequests || 0) + (summary.errorRequests || 0);
  const totalSkipped = summary.skippedRequests || 0;
  const skippedByBail = summary.skippedByBail || 0;
  const skippedByUser = Math.max(totalSkipped - skippedByBail, 0);

  const parts = [];
  if (passed > 0) parts.push(chalk.green(`${passed} Passed`));
  if (failedOrErrored > 0) parts.push(chalk.red(`${failedOrErrored} Failed`));
  if (skippedByUser > 0) parts.push(chalk.magenta(`${skippedByUser} Skipped`));
  if (skippedByBail > 0) parts.push(chalk.hex(constants.COLORS.ORANGE)(`${skippedByBail} Skipped (Bail)`));

  return parts.length ? `${total} (${parts.join(', ')})` : `${total}`;
};

const printGenericTable = (headers, rows, title) => {
  const colAligns = headers.map((_, idx) => (idx === 0 ? 'left' : 'center'));
  const table = new Table({ head: headers, style: { head: [], border: [] }, colAligns });
  rows.forEach((row) => table.push(row));
  console.log('\n' + chalk.bold(title));
  console.log(table.toString());
};

const UNSUPPORTED_REQUESTS_MESSAGE = 'WebSocket and gRPC requests are not supported in CLI';
const UNSUPPORTED_REQUEST_TYPES = ['grpc-request', 'ws-request'];

const isUnsupportedRequest = (item) => UNSUPPORTED_REQUEST_TYPES.includes(item.type);

const printRunSummary = (results, { unsupportedCount = 0 } = {}) => {
  const summary = getRunnerSummary(results);

  if (!results.length) {
    const message = unsupportedCount > 0 ? UNSUPPORTED_REQUESTS_MESSAGE : 'No requests found';
    console.log('\n' + chalk.yellow(message) + '\n');
    return summary;
  }

  const duration = Math.round(
    results.reduce((acc, res) => acc + (res.runDuration || 0), 0) * 1000
  );

  const totalTests = summary.totalTests + summary.totalPreRequestTests + summary.totalPostResponseTests;
  const passedTests = summary.passedTests + summary.passedPreRequestTests + summary.passedPostResponseTests;
  const failedTests = summary.failedTests + summary.failedPreRequestTests + summary.failedPostResponseTests;

  const hasFailures
    = summary.failedRequests > 0
      || summary.failedAssertions > 0
      || failedTests > 0
      || (summary.errorRequests || 0) > 0;

  const status = hasFailures
    ? chalk.red.bold('✗ FAIL')
    : chalk.green.bold('✓ PASS');

  const requests = formatRequestsCellFromSummary(summary);
  const tests = `${passedTests}/${totalTests}`;
  const assertions = `${summary.passedAssertions}/${summary.totalAssertions}`;

  const headers = [chalk.bold('Metric'), chalk.bold('Result')];
  const rows = [
    ['Status', status],
    ['Requests', requests],
    ['Tests', tests],
    ['Assertions', assertions],
    ['Duration (ms)', duration]
  ];

  printGenericTable(headers, rows, '📊 Execution Summary');

  if (unsupportedCount > 0) {
    const noun = unsupportedCount === 1 ? 'request' : 'requests';
    console.log(chalk.yellow(`Ignored ${unsupportedCount} ${noun}. ${UNSUPPORTED_REQUESTS_MESSAGE}\n`));
  }

  return summary;
};

const getJsSandboxRuntime = (sandbox) => {
  return sandbox === 'safe' ? 'quickjs' : 'nodevm';
};

const builder = async (yargs) => {
  yargs
    .option('r', {
      describe: 'Indicates a recursive run',
      type: 'boolean',
      default: false
    })
    .option('cacert', {
      type: 'string',
      description: 'CA certificate to verify peer against'
    })
    .option('ignore-truststore', {
      type: 'boolean',
      default: false,
      description:
        'The specified custom CA certificate (--cacert) will be used exclusively and the default truststore is ignored, if this option is specified. Evaluated in combination with "--cacert" only.'
    })
    .option('disable-cookies', {
      type: 'boolean',
      default: false,
      description: 'Disable automatic saving and sending of cookies between requests'
    })
    .option('env', {
      describe: 'Environment variables',
      type: 'string'
    })
    .option('env-file', {
      describe: 'Path to environment file (.bru or .json) - absolute or relative',
      type: 'string'
    })
    .option('global-env', {
      describe: 'Global environment name (requires collection to be in a workspace)',
      type: 'string'
    })
    .option('workspace-path', {
      describe: 'Path to workspace directory (auto-detected if not provided)',
      type: 'string'
    })
    .option('env-var', {
      describe: 'Overwrite a single environment variable, multiple usages possible',
      type: 'string'
    })
    .option('global-env-var', {
      describe: 'Overwrite a single global environment variable, multiple usages possible',
      type: 'string'
    })
    .option('sandbox', {
      describe: 'Javascript sandbox to use; available sandboxes are "safe" (default) or "developer"',
      default: 'safe',
      type: 'string'
    })
    .option('cache-modules', {
      type: 'boolean',
      default: false,
      describe: 'Share npm modules across script runs in the developer sandbox'
    })
    .option('experimental-cache-modules', {
      type: 'boolean',
      default: false,
      deprecated: 'use --cache-modules',
      describe: 'Share npm modules across script runs in the developer sandbox'
    })
    .option('output', {
      alias: 'o',
      describe: 'Path to write file results to',
      type: 'string'
    })
    .option('format', {
      alias: 'f',
      describe: 'Format of the file results; available formats are "json" (default), "junit" or "html"',
      default: 'json',
      type: 'string'
    })
    .option('reporter-json', {
      describe: 'Path to write json file results to',
      type: 'string'
    })
    .option('reporter-junit', {
      describe: 'Path to write junit file results to',
      type: 'string'
    })
    .option('reporter-html', {
      describe: 'Path to write html file results to',
      type: 'string'
    })
    .option('insecure', {
      type: 'boolean',
      description: 'Allow insecure server connections'
    })
    .option('http-version', {
      type: 'string',
      choices: HTTP_VERSION_MODES,
      description: 'HTTP version for requests: 1.1 (default), 2 (forced), or auto (negotiate via ALPN, fall back to 1.1)'
    })
    .option('tests-only', {
      type: 'boolean',
      description: 'Only run requests that have a test or active assertion'
    })
    .option('bail', {
      type: 'boolean',
      description: 'Stop execution after a failure of a request, test, or assertion'
    })
    .option('reporter-skip-all-headers', {
      type: 'boolean',
      description: 'Omit headers from the reporter output',
      default: false
    })
    .option('reporter-skip-headers', {
      type: 'array',
      description: 'Skip specific headers from the reporter output',
      default: []
    })
    .option('reporter-skip-request-body', {
      type: 'boolean',
      description: 'Omit request body from the reporter output',
      default: false
    })
    .option('reporter-skip-response-body', {
      type: 'boolean',
      description: 'Omit response body from the reporter output',
      default: false
    })
    .option('reporter-skip-body', {
      type: 'boolean',
      description: 'Omit both request and response bodies from the reporter output',
      default: false
    })
    .option('client-cert-config', {
      type: 'string',
      description: 'Path to the Client certificate config file used for securing the connection in the request'
    })
    .option('noproxy', {
      type: 'boolean',
      description: 'Disable all proxy settings (both collection-defined and system proxies)',
      default: false
    })
    .option('cache-ssl-session', {
      type: 'boolean',
      description: 'Enable SSL session caching — reuses TLS sessions across requests for faster handshakes',
      default: false
    })
    .option('delay', {
      type: 'number',
      description: 'Delay between each requests (in miliseconds)'
    })
    .option('tags', {
      type: 'string',
      description: 'Tags to include in the run, matched against a request\'s own tags and its folders\' tags'
    })
    .option('exclude-tags', {
      type: 'string',
      description: 'Tags to exclude from the run, matched against a request\'s own tags and its folders\' tags'
    })
    .option('verbose', {
      type: 'boolean',
      description: 'Allow verbose output for debugging purposes'
    })
    .option('print-response', {
      type: 'boolean',
      description: 'Print each response body to stdout. All other output goes to stderr'
    })
    .option('print-response-mode', {
      type: 'string',
      choices: PRINT_RESPONSE_MODES,
      description: 'What --print-response prints: "body" (default), "headers" or "full". Implies --print-response'
    })
    .example('$0 run request.bru', 'Run a request')
    .example('$0 run request.bru --env local', 'Run a request with the environment set to local')
    .example('$0 run request.bru --env-file env.bru', 'Run a request with the environment from env.bru file')
    .example('$0 run folder', 'Run all requests in a folder')
    .example('$0 run folder -r', 'Run all requests in a folder recursively')
    .example('$0 run request.bru --http-version 2', 'Run a request over HTTP/2 (forced)')
    .example('$0 run folder --http-version auto', 'Run a folder, negotiating HTTP/2 via ALPN with HTTP/1.1 fallback')
    .example('$0 run request.bru folder', 'Run a request and all requests in a folder')
    .example('$0 run --reporter-skip-all-headers', 'Run all requests in a folder recursively with omitted headers from the reporter output')
    .example('$0 run --reporter-skip-request-body', 'Run all requests with request bodies omitted from the reporter output')
    .example('$0 run --reporter-skip-response-body', 'Run all requests with response bodies omitted from the reporter output')
    .example('$0 run --reporter-skip-body', 'Run all requests with both request and response bodies omitted from the reporter output')
    .example(
      '$0 run --reporter-skip-headers "Authorization"',
      'Run all requests in a folder recursively with skipped headers from the reporter output'
    )
    .example(
      '$0 run request.bru --env local --env-var secret=xxx',
      'Run a request with the environment set to local and overwrite the variable secret with value xxx'
    )
    .example(
      '$0 run request.bru --output results.json',
      'Run a request and write the results to results.json in the current directory'
    )
    .example(
      '$0 run request.bru --output results.xml --format junit',
      'Run a request and write the results to results.xml in junit format in the current directory'
    )
    .example(
      '$0 run request.bru --output results.html --format html',
      'Run a request and write the results to results.html in html format in the current directory'
    )
    .example(
      '$0 run request.bru --reporter-junit results.xml --reporter-html results.html',
      'Run a request and write the results to results.html in html format and results.xml in junit format in the current directory'
    )
    .example('$0 run request.bru --tests-only', 'Run all requests that have a test')
    .example(
      '$0 run request.bru --cacert myCustomCA.pem',
      'Use a custom CA certificate in combination with the default truststore when validating the peer of this request.'
    )
    .example(
      '$0 run folder --cacert myCustomCA.pem --ignore-truststore',
      'Use a custom CA certificate exclusively when validating the peers of the requests in the specified folder.'
    )
    .example('$0 run --client-cert-config client-cert-config.json', 'Run a request with Client certificate configurations')
    .example('$0 run folder --delay delayInMs', 'Run a folder with given miliseconds delay between each requests.')
    .example('$0 run --noproxy', 'Run requests with system proxy disabled')
    .example(
      '$0 run folder --tags=hello,world --exclude-tags=skip',
      'Run only requests with tags "hello" or "world" and exclude any request with tag "skip".'
    )
    .example(
      '$0 run request.bru --global-env production',
      'Run a request with the global environment set to production'
    )
    .example(
      '$0 run request.bru --global-env production --workspace-path /path/to/workspace',
      'Run a request with a global environment from the specified workspace'
    )
    .example(
      '$0 run request.bru --global-env production --global-env-var TOKEN=xxx',
      'Run a request, overriding a global environment variable for this run only'
    )
    .example('$0 run request.bru --env dev --print-response | jq .id', 'Run a request and pipe its response body to jq')
    .example('$0 run request.bru --print-response-mode full', 'Run a request and print its status line, headers and body to stdout');
};

const handler = async function (argv) {
  let restoreConsole = null;
  try {
    let {
      paths,
      cacert,
      ignoreTruststore,
      disableCookies,
      env,
      envFile,
      globalEnv,
      workspacePath,
      envVar,
      globalEnvVar,
      insecure,
      httpVersion,
      r: recursive,
      output: outputPath,
      format,
      reporterJson,
      reporterJunit,
      reporterHtml,
      sandbox,
      cacheModules: cacheModulesFlag,
      experimentalCacheModules,
      testsOnly,
      bail,
      reporterSkipAllHeaders,
      reporterSkipHeaders,
      reporterSkipRequestBody,
      reporterSkipResponseBody,
      reporterSkipBody,
      clientCertConfig,
      noproxy,
      cacheSslSession,
      delay,
      tags: includeTags,
      excludeTags,
      verbose,
      printResponse: shouldPrintResponse,
      printResponseMode
    } = argv;

    // Keep stdout for the printed responses only, so it can be piped into other tools
    if (printResponseMode) {
      shouldPrintResponse = true;
    }
    if (shouldPrintResponse) {
      matchChalkLevelToStderr();
      restoreConsole = redirectConsoleToStderr();
    }
    const collectionPath = process.cwd();

    const collection = createCollectionJsonFromPathname(collectionPath);
    const { root: collectionRoot, brunoConfig } = collection;

    if (clientCertConfig) {
      try {
        const clientCertConfigExists = await exists(clientCertConfig);
        if (!clientCertConfigExists) {
          console.error(chalk.red(`Client Certificate Config file "${clientCertConfig}" does not exist.`));
          process.exit(constants.EXIT_STATUS.ERROR_FILE_NOT_FOUND);
        }

        const clientCertConfigFileContent = fs.readFileSync(clientCertConfig, 'utf8');
        let clientCertConfigJson;

        try {
          clientCertConfigJson = JSON.parse(clientCertConfigFileContent);
        } catch (err) {
          console.error(chalk.red(`Failed to parse Client Certificate Config JSON: ${err.message}`));
          process.exit(constants.EXIT_STATUS.ERROR_INVALID_FILE);
        }

        if (clientCertConfigJson?.enabled && Array.isArray(clientCertConfigJson?.certs)) {
          if (brunoConfig.clientCertificates) {
            brunoConfig.clientCertificates.certs.push(...clientCertConfigJson.certs);
          } else {
            brunoConfig.clientCertificates = { certs: clientCertConfigJson.certs };
          }
          console.log(chalk.green(`Client certificates has been added`));
        } else {
          console.warn(chalk.yellow(`Client certificate configuration is enabled, but it either contains no valid "certs" array or the added configuration has been set to false`));
        }
      } catch (err) {
        console.error(chalk.red(`Unexpected error: ${err.message}`));
        process.exit(constants.EXIT_STATUS.ERROR_GENERIC);
      }
    }

    const runtimeVariables = {};
    let envVars = {};
    let globalEnvVars = {};
    let envFileDescriptor = null;
    let globalEnvFileDescriptor = null;
    // Enabled entries of an `--env-file`, handed to a `--env` passed alongside it: both files'
    // variables reach the same runtime map, but only the `--env` file is written back, and a name
    // belongs to the file that declares it.
    let envFileVariables = [];
    // --env-var overrides as Map<name, injected value>. The persistence layer compares the
    // script's resulting value against the injected value to tell a leaked override (same
    // value passed through unchanged) apart from a deliberate same-named script write that
    // must reach disk. Typical use: CI injects a secret the CLI can't decrypt at rest.
    const envVarOverrides = new Map();
    // --global-env-var overrides as Map<name, injected value>. Same leak-guard contract as
    // envVarOverrides above, but scoped to the global environment .yml file.
    const globalEnvVarOverrides = new Map();

    const resolveEnvFileFormat = (filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.json') return 'json';
      if (ext === '.yml') return 'yml';
      return 'bru';
    };

    // Load --env-file if provided
    if (envFile) {
      const envFilePath = path.resolve(collectionPath, envFile);
      if (!(await exists(envFilePath))) {
        console.error(chalk.red(`Environment file not found: `) + chalk.dim(envFile));
        process.exit(constants.EXIT_STATUS.ERROR_ENV_NOT_FOUND);
      }
      try {
        // An `--env-file` is loaded exactly as the file reads: its `extends` chain is left
        // unresolved, even when the path points at one of the collection's own environments.
        const { variables: environmentVariables, ownVariables } = loadEnvironmentFromFile({
          filePath: envFilePath,
          resolveInheritance: false
        });
        envVars = environmentVariables;
        envFileVariables = ownVariables;
        envFileDescriptor = {
          path: envFilePath,
          format: resolveEnvFileFormat(envFilePath)
        };
      } catch (err) {
        console.error(chalk.red(`Failed to parse environment file: ${err.message}`));
        process.exit(constants.EXIT_STATUS.ERROR_INVALID_FILE);
      }
    }

    // Fall back to the collection's configured default environment
    // (bruno.json presets.defaultEnvironment) when no environment was
    // specified via --env or --env-file.
    const defaultEnvironment = brunoConfig?.presets?.defaultEnvironment;
    if (!env && !envFile && defaultEnvironment) {
      // The default environment name comes from shared collection config, so it is
      // untrusted. Only accept a bare file name so a crafted value (path separators or
      // traversal) can't load a file outside environments/.
      if (!isSafeFileName(defaultEnvironment)) {
        console.warn(
          chalk.yellow(`Ignoring invalid default environment name: `) + chalk.dim(defaultEnvironment)
        );
      } else {
        const envExt = FORMAT_CONFIG[collection.format].ext;
        const defaultEnvFilePath = path.join(collectionPath, 'environments', `${defaultEnvironment}${envExt}`);
        if (await exists(defaultEnvFilePath)) {
          try {
            const { variables: environmentVariables, inheritedVariables: inheritedEnvironmentVariables } = loadEnvironmentFromFile({ filePath: defaultEnvFilePath, name: defaultEnvironment });
            envVars = { ...envVars, ...environmentVariables };
            envFileDescriptor = {
              path: defaultEnvFilePath,
              format: collection.format,
              inheritedEnvironmentVariables
            };
            console.log(chalk.dim(`Using default environment: ${defaultEnvironment}`));
          } catch (err) {
            console.error(chalk.red(`Failed to parse default environment file: ${err.message}`));
            process.exit(constants.EXIT_STATUS.ERROR_INVALID_FILE);
          }
        } else {
          console.warn(
            chalk.yellow(`Configured default environment not found: `)
            + chalk.dim(`environments/${defaultEnvironment}${envExt}`)
          );
        }
      }
    }

    // Load --env and merge (collection env takes precedence)
    if (env) {
      const envExt = FORMAT_CONFIG[collection.format].ext;
      const collectionEnvFilePath = path.join(collectionPath, 'environments', `${env}${envExt}`);
      if (!(await exists(collectionEnvFilePath))) {
        console.error(chalk.red(`Environment file not found: `) + chalk.dim(`environments/${env}${envExt}`));
        process.exit(constants.EXIT_STATUS.ERROR_ENV_NOT_FOUND);
      }
      try {
        const { variables: environmentVariables, inheritedVariables: inheritedEnvironmentVariables } = loadEnvironmentFromFile({ filePath: collectionEnvFilePath, name: env });
        envVars = { ...envVars, ...environmentVariables };
        envFileDescriptor = {
          path: collectionEnvFilePath,
          format: collection.format,
          inheritedEnvironmentVariables,
          envFileVariables
        };
      } catch (err) {
        console.error(chalk.red(`Failed to parse Environment file: ${err.message}`));
        process.exit(constants.EXIT_STATUS.ERROR_INVALID_FILE);
      }
    }

    if (globalEnv) {
      const findWorkspacePath = (startPath) => {
        let currentPath = startPath;
        while (currentPath !== path.dirname(currentPath)) {
          const workspaceYmlPath = path.join(currentPath, 'workspace.yml');
          if (fs.existsSync(workspaceYmlPath)) {
            return currentPath;
          }
          currentPath = path.dirname(currentPath);
        }
        return null;
      };

      if (!workspacePath) {
        workspacePath = findWorkspacePath(collectionPath);
      }

      if (!workspacePath) {
        console.error(chalk.red(`Workspace not found. Please specify a workspace path using --workspace-path or ensure the collection is inside a workspace directory.`));
        process.exit(constants.EXIT_STATUS.ERROR_GLOBAL_ENV_REQUIRES_WORKSPACE);
      }

      const workspaceExists = await exists(workspacePath);
      if (!workspaceExists) {
        console.error(chalk.red(`Workspace path not found: `) + chalk.dim(workspacePath));
        process.exit(constants.EXIT_STATUS.ERROR_WORKSPACE_NOT_FOUND);
      }

      const workspaceYmlPath = path.join(workspacePath, 'workspace.yml');
      const workspaceYmlExists = await exists(workspaceYmlPath);
      if (!workspaceYmlExists) {
        console.error(chalk.red(`Invalid workspace: workspace.yml not found in `) + chalk.dim(workspacePath));
        process.exit(constants.EXIT_STATUS.ERROR_WORKSPACE_NOT_FOUND);
      }

      const globalEnvFilePath = path.join(workspacePath, 'environments', `${globalEnv}.yml`);
      const globalEnvFileExists = await exists(globalEnvFilePath);
      if (!globalEnvFileExists) {
        console.error(chalk.red(`Global environment not found: `) + chalk.dim(`environments/${globalEnv}.yml`));
        console.error(chalk.dim(`Workspace: ${workspacePath}`));
        process.exit(constants.EXIT_STATUS.ERROR_GLOBAL_ENV_NOT_FOUND);
      }

      try {
        const { variables: environmentVariables, inheritedVariables: inheritedEnvironmentVariables } = loadEnvironmentFromFile({ filePath: globalEnvFilePath, name: globalEnv });
        globalEnvVars = environmentVariables;
        globalEnvFileDescriptor = {
          path: globalEnvFilePath,
          format: 'yml',
          inheritedEnvironmentVariables
        };
      } catch (err) {
        console.error(chalk.red(`Failed to parse global environment: ${err.message}`));
        process.exit(constants.EXIT_STATUS.ERROR_INVALID_FILE);
      }
    }

    if (envVar) {
      let processVars;
      if (typeof envVar === 'string') {
        processVars = [envVar];
      } else if (typeof envVar === 'object' && Array.isArray(envVar)) {
        processVars = envVar;
      } else {
        console.error(chalk.red(`overridable environment variables not parsable: use name=value`));
        process.exit(constants.EXIT_STATUS.ERROR_MALFORMED_ENV_OVERRIDE);
      }
      if (processVars && Array.isArray(processVars)) {
        for (const value of processVars.values()) {
          // split the string at the first equals sign
          const match = value.match(/^([^=]+)=(.*)$/);
          if (!match) {
            console.error(
              chalk.red(`Overridable environment variable not correct: use name=value - presented: `)
              + chalk.dim(`${value}`)
            );
            process.exit(constants.EXIT_STATUS.ERROR_INCORRECT_ENV_OVERRIDE);
          }
          envVars[match[1]] = match[2];
          envVarOverrides.set(match[1], match[2]);
        }
      }
    }

    if (globalEnvVar) {
      let processVars;
      if (typeof globalEnvVar === 'string') {
        processVars = [globalEnvVar];
      } else if (typeof globalEnvVar === 'object' && Array.isArray(globalEnvVar)) {
        processVars = globalEnvVar;
      } else {
        console.error(chalk.red(`overridable global environment variables not parsable: use name=value`));
        process.exit(constants.EXIT_STATUS.ERROR_MALFORMED_ENV_OVERRIDE);
      }
      if (processVars && Array.isArray(processVars)) {
        for (const value of processVars.values()) {
          // split the string at the first equals sign
          const match = value.match(/^([^=]+)=(.*)$/);
          if (!match) {
            console.error(
              chalk.red(`Overridable global environment variable not correct: use name=value - presented: `)
              + chalk.dim(`${value}`)
            );
            process.exit(constants.EXIT_STATUS.ERROR_INCORRECT_ENV_OVERRIDE);
          }
          globalEnvVars[match[1]] = match[2];
          globalEnvVarOverrides.set(match[1], match[2]);
        }
      }
    }

    const options = getOptions();
    if (bail) {
      options['bail'] = true;
    }
    if (insecure) {
      options['insecure'] = true;
    }
    if (httpVersion) {
      options['httpVersion'] = httpVersion;
    }
    if (disableCookies) {
      options['disableCookies'] = true;
    }
    if (noproxy) {
      options['noproxy'] = true;
    }
    if (cacheSslSession) {
      options['cacheSslSession'] = true;
    }
    if (verbose) {
      options['verbose'] = true;
    }
    if (experimentalCacheModules) {
      console.warn(chalk.yellow('--experimental-cache-modules is deprecated and will be removed in a future release; use --cache-modules instead'));
    }
    const cacheModules = cacheModulesFlag === true || experimentalCacheModules === true;
    if (cacheModules && sandbox !== 'developer') {
      console.warn(chalk.yellow('--cache-modules requires --sandbox developer; ignoring flag'));
    }
    options['cacheModules'] = sandbox === 'developer' && cacheModules;
    if (cacert && cacert.length) {
      if (insecure) {
        console.error(chalk.red(`Ignoring the cacert option since insecure connections are enabled`));
      } else {
        const pathExists = await exists(cacert);
        if (pathExists) {
          options['cacert'] = cacert;
        } else {
          console.error(chalk.red(`Cacert File ${cacert} does not exist`));
        }
      }
    }
    options['ignoreTruststore'] = ignoreTruststore;

    includeTags = includeTags ? includeTags.split(',') : [];
    excludeTags = excludeTags ? excludeTags.split(',') : [];

    if (['json', 'junit', 'html'].indexOf(format) === -1) {
      console.error(chalk.red(`Format must be one of "json", "junit or "html"`));
      process.exit(constants.EXIT_STATUS.ERROR_INCORRECT_OUTPUT_FORMAT);
    }

    const formats = {};

    // Maintains back compat with --format and --output
    if (outputPath && outputPath.length) {
      formats[format] = outputPath;
    }

    if (reporterHtml && reporterHtml.length) {
      formats['html'] = reporterHtml;
    }

    if (reporterJson && reporterJson.length) {
      formats['json'] = reporterJson;
    }

    if (reporterJunit && reporterJunit.length) {
      formats['junit'] = reporterJunit;
    }

    // load .env file at root of collection if it exists
    const dotEnvPath = path.join(collectionPath, '.env');
    const dotEnvExists = await exists(dotEnvPath);
    const processEnvVars = {
      ...process.env
    };
    if (dotEnvExists) {
      const content = fs.readFileSync(dotEnvPath, 'utf8');
      const jsonData = parseDotEnv(content);

      forOwn(jsonData, (value, key) => {
        processEnvVars[key] = value;
      });
    }

    let requestItems = [];
    const results = [];

    if (!paths || !paths.length) {
      paths = ['./'];
      recursive = true;
    }

    const resolvedPaths = paths.map((p) => path.resolve(process.cwd(), p));

    for (const resolvedPath of resolvedPaths) {
      const pathExists = await exists(resolvedPath);
      if (!pathExists) {
        console.error(chalk.red(`Path not found: ${resolvedPath}`));
        process.exit(constants.EXIT_STATUS.ERROR_FILE_NOT_FOUND);
      }
    }

    requestItems = getCallStack(resolvedPaths, collection, { recursive });

    if (testsOnly) {
      requestItems = requestItems.filter((item) => {
        const requestHasTests = hasExecutableTestInScript(item.request?.tests);
        const requestHasActiveAsserts = item.request?.assertions.some((x) => x.enabled) || false;

        const preRequestScript = item.request?.script?.req;
        const requestHasPreRequestTests = hasExecutableTestInScript(preRequestScript);

        const postResponseScript = item.request?.script?.res;
        const requestHasPostResponseTests = hasExecutableTestInScript(postResponseScript);

        return requestHasTests || requestHasActiveAsserts || requestHasPreRequestTests || requestHasPostResponseTests;
      });
    }

    if (includeTags.length || excludeTags.length) {
      const effectiveTagsByPathname = getEffectiveTagsByPathname(collection);
      requestItems = requestItems.filter((item) => {
        return isRequestTagsIncluded(effectiveTagsByPathname.get(item.pathname) || [], includeTags, excludeTags);
      });
    }

    const totalBeforeUnsupportedFilter = requestItems.length;
    requestItems = requestItems.filter((item) => !isUnsupportedRequest(item));
    const unsupportedCount = totalBeforeUnsupportedFilter - requestItems.length;

    const runtime = getJsSandboxRuntime(sandbox);

    const collectionRootFile = collection.format === 'yml' ? 'opencollection.yml' : 'collection.bru';
    const collectionRootPath = path.join(collectionPath, collectionRootFile);
    const persistPaths = {
      envFile: envFileDescriptor,
      globalEnvFile: globalEnvFileDescriptor,
      collectionRootPath,
      envVarOverrides,
      globalEnvVarOverrides
    };

    // Fetch system proxy once for all requests (skip if --noproxy flag is set)
    if (!noproxy) {
      try {
        options['cachedSystemProxy'] = await getSystemProxy();
      } catch (error) {
        console.warn(chalk.yellow('Failed to detect system proxy, continuing without system proxy'));
      }
    }

    const createSkippedResult = (requestItem, skipReason) => {
      const relativePath = path.relative(collectionPath, requestItem.pathname);
      return {
        test: { filename: relativePath },
        request: { method: requestItem.request?.method || null, url: requestItem.request?.url || null, headers: null, data: null },
        response: { status: 'skipped', statusText: null, data: null, responseTime: 0 },
        status: 'skipped',
        skipped: true,
        skipReason,
        assertionResults: [],
        testResults: [],
        preRequestTestResults: [],
        postResponseTestResults: [],
        runDuration: 0,
        suitename: stripExtension(requestItem.pathname),
        name: requestItem.name,
        path: relativePath
      };
    };

    /**
     * Halt raised by the run (--bail on a failure, or a script calling bru.runner.stopExecution()).
     *
     * @property {string|null} haltedBy - what halted the run: 'bail' | 'stopExecution'
     * @property {string|null} haltedAtRequest - request that halted it, e.g. 'Get Users'
     * @property {string|null} haltedReason - e.g. 'test failure' | 'assertion failure' | 'stopExecution'
     * @property {number|null} remainingRequests - requests that never ran, e.g. 2
     */
    const haltState = {
      haltedBy: null,
      haltedAtRequest: null,
      haltedReason: null,
      remainingRequests: null
    };

    // Aborted by haltRun; cancels any in-flight request that received its signal.
    const runAbortController = new AbortController();

    const runAbortSignal = runAbortController.signal;

    const haltRun = (reason, details = {}) => {
      if (haltState.haltedBy) {
        return;
      }
      Object.assign(haltState, { haltedBy: reason, ...details });
      runAbortController.abort(reason);
    };

    const runSingleRequestByPathname = async (relativeItemPathname) => {
      const ext = FORMAT_CONFIG[collection.format].ext;
      return new Promise(async (resolve, reject) => {
        let itemPathname = path.join(collectionPath, relativeItemPathname);
        if (itemPathname && !itemPathname?.endsWith(ext)) {
          itemPathname = `${itemPathname}${ext}`;
        }
        const requestItem = cloneDeep(findItemInCollection(collection, itemPathname));
        if (requestItem) {
          if (isUnsupportedRequest(requestItem)) {
            resolve({ status: 'skipped' });
            return;
          }

          const res = await runSingleRequest(
            requestItem,
            collectionPath,
            runtimeVariables,
            envVars,
            processEnvVars,
            brunoConfig,
            collectionRoot,
            runtime,
            collection,
            runSingleRequestByPathname,
            globalEnvVars,
            persistPaths,
            runAbortSignal
          );
          resolve(res?.response);
        }
        reject(`bru.runRequest: invalid request path - ${itemPathname}`);
      });
    };

    const runStartTime = new Date().toISOString();
    let currentRequestIndex = 0;
    let nJumps = 0; // count the number of jumps to avoid infinite loops
    let isFirstRequest = true;
    const isValidDelay = !Number.isNaN(delay) && delay > 0;
    const responsePrinter = shouldPrintResponse
      ? createResponsePrinter({ mode: printResponseMode, multiple: requestItems.length > 1 })
      : null;
    while (currentRequestIndex < requestItems.length) {
      if (!isFirstRequest && isValidDelay && !runAbortSignal.aborted) {
        console.log(chalk.yellow(`Waiting for ${delay}ms or ${(delay / 1000).toFixed(3)}s before next request.`));
        await setTimeout(delay, undefined, { signal: runAbortSignal }).catch(() => {});
      }

      if (!isFirstRequest && Number.isNaN(delay)) {
        console.log(chalk.red(`Ignoring delay because it's not a valid number.`));
      }
      isFirstRequest = false;

      const requestItem = cloneDeep(requestItems[currentRequestIndex]);
      const { name, pathname } = requestItem;

      const start = process.hrtime();
      // rawResponseBody is only for printing; keep the raw bytes out of the reports
      const { rawResponseBody, ...result } = await runSingleRequest(
        requestItem,
        collectionPath,
        runtimeVariables,
        envVars,
        processEnvVars,
        brunoConfig,
        collectionRoot,
        runtime,
        collection,
        runSingleRequestByPathname,
        globalEnvVars,
        persistPaths,
        runAbortSignal
      );
      const resultPath = result.test?.filename || path.relative(collectionPath, pathname);

      results.push({
        ...result,
        runDuration: process.hrtime(start)[0] + process.hrtime(start)[1] / 1e9,
        suitename: stripExtension(pathname),
        name,
        path: resultPath
      });

      // Print before the reporter sanitization below, which may strip the body and headers.
      // Only top-level runner responses are printed, not those of nested bru.runRequest() calls.
      if (responsePrinter) {
        await responsePrinter.print(result, { label: resultPath, rawBody: rawResponseBody });
      }

      sanitizeResultsForReporter(results, {
        skipAllHeaders: reporterSkipAllHeaders,
        skipHeaders: reporterSkipHeaders,
        skipRequestBody: reporterSkipRequestBody || reporterSkipBody,
        skipResponseBody: reporterSkipResponseBody || reporterSkipBody
      });

      // bail if option is set and there is a failure
      if (bail) {
        const requestFailure = result?.error && !result?.skipped;
        const testFailure = result?.testResults?.find((iter) => iter.status === 'fail');
        const assertionFailure = result?.assertionResults?.find((iter) => iter.status === 'fail');
        const preRequestTestFailure = result?.preRequestTestResults?.find((iter) => iter.status === 'fail');
        const postResponseTestFailure = result?.postResponseTestResults?.find((iter) => iter.status === 'fail');
        if (requestFailure || testFailure || assertionFailure || preRequestTestFailure || postResponseTestFailure) {
          // Pick the most specific reason for the user-facing message
          let bailReason;
          if (requestFailure) bailReason = 'request failure';
          else if (assertionFailure) bailReason = 'assertion failure';
          else if (preRequestTestFailure) bailReason = 'pre-request test failure';
          else if (postResponseTestFailure) bailReason = 'post-response test failure';
          else bailReason = 'test failure';

          const remainingItems = requestItems.slice(currentRequestIndex + 1);

          // Synthesize "Skipped (Bail)" placeholder results for the requests that never
          // ran due to bail. These let getRunnerSummary count them as skipped, and the
          // summary table can distinguish them from user-initiated skips via skipReason.
          for (const request of remainingItems) {
            const skippedResult = createSkippedResult(request, 'bail');
            results.push(skippedResult);
            if (responsePrinter) {
              await responsePrinter.print(skippedResult, { label: skippedResult.path });
            }
          }

          haltRun('bail', { haltedAtRequest: name, haltedReason: bailReason, remainingRequests: remainingItems.length });

          console.log(
            '\n' + chalk.hex(constants.COLORS.ORANGE)(
              `Bail: Stopping run, ${bailReason} in "${name}". Remaining ${remainingItems.length} request(s) skipped.`
            )
          );

          break;
        }
      }

      // determine next request
      const nextRequestName = result?.nextRequestName;

      if (result?.shouldStopRunnerExecution) {
        const remainingItems = requestItems.slice(currentRequestIndex + 1);

        for (const request of remainingItems) {
          const skippedResult = createSkippedResult(request, 'stopExecution');
          results.push(skippedResult);
          if (responsePrinter) {
            await responsePrinter.print(skippedResult, { label: skippedResult.path });
          }
        }

        haltRun('stopExecution', {
          haltedAtRequest: name,
          haltedReason: 'stopExecution',
          remainingRequests: remainingItems.length
        });
        break;
      }

      if (nextRequestName !== undefined) {
        nJumps++;
        if (nJumps > 10000) {
          console.error(chalk.red(`Too many jumps, possible infinite loop`));
          process.exit(constants.EXIT_STATUS.ERROR_INFINITE_LOOP);
        }
        if (nextRequestName === null) {
          break;
        }
        const nextRequestIdx = requestItems.findIndex((iter) => iter.name === nextRequestName);
        if (nextRequestIdx >= 0) {
          currentRequestIndex = nextRequestIdx;
        } else {
          console.error('Could not find request with name \'' + nextRequestName + '\'');
          currentRequestIndex++;
        }
      } else {
        currentRequestIndex++;
      }
    }

    const skippedFiles = global.brunoSkippedFiles || [];
    const skippedFileResults = createSkippedFileResults(skippedFiles, collectionPath);
    results.push(...skippedFileResults);

    if (responsePrinter) {
      // Files that failed to parse are only printed when they were part of what was selected, so an
      // unrelated broken file doesn't add separators to the output of `bru run some-request.bru`
      for (const [index, skippedFile] of skippedFiles.entries()) {
        if (isPathSelected(skippedFile.path, resolvedPaths, { recursive })) {
          const skippedResult = skippedFileResults[index];
          await responsePrinter.print(skippedResult, { label: skippedResult.path });
        }
      }
      await responsePrinter.flush();
    }

    const summary = printRunSummary(results, { unsupportedCount });
    const runCompletionTime = new Date().toISOString();
    const totalTime = results.reduce((acc, res) => acc + res.response.responseTime, 0);
    if (results.length) {
      console.log(chalk.dim(chalk.grey(`Ran all requests - ${totalTime} ms`)));
    }

    try { closeAllSessions(); } catch (_) {}

    // Extract environment name from envVars if available
    const environmentName = envVars?.__name__ || null;

    const formatKeys = Object.keys(formats);
    if (formatKeys && formatKeys.length > 0) {
      const outputJson = {
        summary,
        results
      };

      const reporters = {
        json: (path) => fs.writeFileSync(path, JSON.stringify(outputJson, null, 2)),
        junit: (path) => makeJUnitOutput(results, path),
        html: (path) => makeHtmlOutput(outputJson, path, { runStartTime, runCompletionTime, environment: environmentName })
      };

      for (const formatter of Object.keys(formats)) {
        const reportPath = formats[formatter];
        const reporter = reporters[formatter];

        // Skip formatters lacking an output path.
        if (!reportPath || reportPath.length === 0) {
          continue;
        }

        const outputDir = path.dirname(reportPath);
        const outputDirExists = await exists(outputDir);
        if (!outputDirExists) {
          console.error(chalk.red(`Output directory ${outputDir} does not exist`));
          process.exit(constants.EXIT_STATUS.ERROR_MISSING_OUTPUT_DIR);
        }

        if (!reporter) {
          console.error(chalk.red(`Reporter ${formatter} does not exist`));
          process.exit(constants.EXIT_STATUS.ERROR_INCORRECT_OUTPUT_FORMAT);
        }

        reporter(reportPath);

        console.log(chalk.dim(chalk.grey(`Wrote ${formatter} results to ${reportPath}`)));
      }
    }

    if ((summary.failedAssertions + summary.failedTests + summary.failedPreRequestTests + summary.failedPostResponseTests + summary.failedRequests > 0) || (summary?.errorRequests > 0)) {
      process.exit(constants.EXIT_STATUS.ERROR_FAILED_COLLECTION);
    }
  } catch (err) {
    console.log('Something went wrong');
    console.error(chalk.red(err.message));
    process.exit(constants.EXIT_STATUS.ERROR_GENERIC);
  } finally {
    restoreConsole?.();
  }
};

module.exports = {
  command,
  desc,
  builder,
  handler,
  printRunSummary
};
