const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const chalk = require('chalk');
const jsyaml = require('js-yaml');
const axios = require('axios');
const { openApiToBruno, wsdlToBruno, postmanToBruno, postmanToBrunoEnvironment } = require('@usebruno/converters');
const { AUTH_PLACEMENTS, REQUEST_NAME_SOURCES, DEFAULT_AUTH_PLACEMENT, DEFAULT_REQUEST_NAME_SOURCE } = require('@usebruno/common');
const { coerceEnvName, dedupeImportedSecrets, generateUniqueName, sanitizeName, validateName, validateNameError } = require('@usebruno/common').utils;
const { exists, isDirectory, canonicalPath } = require('../utils/filesystem');
const { formatImportSummary, formatImportIssues, formatPackageReport, hasImportErrors } = require('../utils/import-report');
const { writeCollectionLegacy } = require('@usebruno/io');

const command = 'import <type>';
const desc = 'Import a collection (OpenAPI, WSDL, Postman) from other formats';

const IMPORT_TYPES = ['openapi', 'wsdl', 'postman'];
const COLLECTION_FORMATS = ['bru', 'opencollection'];

const WSDL_MAX_SCHEMA_FILE_SIZE = 10 * 1024 * 1024;
const WSDL_SCHEMA_EXTENSIONS = ['.xsd', '.wsdl'];

const builder = (yargs) => {
  yargs
    .positional('type', {
      describe: 'Type of collection to import',
      type: 'string',
      choices: IMPORT_TYPES
    })
    .option('source', {
      alias: 's',
      describe: 'Path to the source file or URL',
      type: 'string',
      demandOption: true
    })
    .option('output', {
      alias: 'o',
      describe: 'Directory to create the collection in',
      type: 'string',
      conflicts: 'output-file'
    })
    .option('output-file', {
      alias: 'f',
      describe: 'Path to the output JSON file',
      type: 'string',
      conflicts: 'output'
    })
    .option('collection-name', {
      alias: 'n',
      describe: 'Name for the imported collection',
      type: 'string'
    })
    .option('collection-format', {
      describe: 'Format of the imported collection (bru or opencollection). If not specified, the default is `opencollection`. Not supported for postman, which always writes opencollection',
      type: 'string',
      choices: COLLECTION_FORMATS
    })
    .option('insecure', {
      type: 'boolean',
      describe: 'Skip SSL certificate verification when fetching from URLs',
      default: false
    })
    .option('group-by', {
      alias: 'g',
      describe: 'How to group the imported requests: "tags" groups by OpenAPI tags, "path" groups by URL path structure (openapi only)',
      type: 'string',
      choices: ['tags', 'path'],
      default: 'tags'
    })
    .option('auth-placement', {
      describe: 'Where to set the spec\'s auth: "request" on each request, "collection" on the collection for requests to inherit. Other schemes stay on their requests (openapi only)',
      type: 'string',
      choices: AUTH_PLACEMENTS,
      default: DEFAULT_AUTH_PLACEMENT
    })
    .option('auth-scheme', {
      describe: 'Select a standalone scheme by name from the top-level security alternatives for collection auth (openapi only)',
      type: 'string',
      requiresArg: true
    })
    .option('request-name-source', {
      describe: 'Field used to name the imported requests: "summary", "operationId", "description" or "path". Missing fields fall back in that order (openapi only)',
      type: 'string',
      choices: REQUEST_NAME_SOURCES,
      default: DEFAULT_REQUEST_NAME_SOURCE
    })
    .option('preserve-scripts', {
      describe: 'Preserve scripts (keep Postman scripts verbatim, no pm.* → bru.* translation) (postman only)',
      type: 'boolean',
      default: false
    })
    .option('env', {
      alias: 'e',
      describe: 'Postman environment export(s) to convert alongside the collection (postman only)',
      type: 'array'
    })
    .example('$0 import openapi --source api.yml --output ~/Desktop/my-collections --collection-name "My API"')
    .example('$0 import openapi -s api.yml -o ~/Desktop/my-collections -n "My API"')
    .example('$0 import openapi --source https://example.com/api-spec.json --output ~/Desktop --collection-name "Remote API"')
    .example('$0 import openapi --source https://self-signed.example.com/api.json --insecure --output ~/Desktop')
    .example('$0 import openapi --source api.yml --output-file ~/Desktop/my-collection.json --collection-name "My API"')
    .example('$0 import openapi -s api.yml -f ~/Desktop/my-collection.json -n "My API"')
    .example('$0 import openapi --source api.yml --output ~/Desktop/my-collections --group-by path')
    .example('$0 import openapi -s api.yml -o ~/Desktop/my-collections -g tags')
    .example('$0 import openapi --source api.yml --output ~/Desktop/my-collections --request-name-source operationId')
    .example('$0 import openapi --source api.yml --output ~/Desktop/my-collections --auth-placement collection')
    .example('$0 import openapi --source api.yml --output my-collections --auth-scheme bearerAuth')
    .example('$0 import wsdl --source service.wsdl --output ~/Desktop/soap-collections --collection-name "SOAP Service"')
    .example('$0 import wsdl -s https://example.com/service.wsdl -o ~/Desktop -n "Remote SOAP Service"')
    .example('$0 import postman --source my-api.postman_collection.json --output ~/Desktop')
    .example('$0 import postman -s my-api.postman_collection.json -o ~/Desktop -n "My API"')
    .example('$0 import postman -s https://example.com/my-api.postman_collection.json -o ~/Desktop --preserve-scripts')
    .example('$0 import postman --source my-api.postman_collection.json --output ~/Desktop/my-collections --env staging.postman_environment.json --env prod.postman_environment.json')
    .example('$0 import postman -s my-api.postman_collection.json -o ~/Desktop/my-collections -e staging.postman_environment.json -e prod.postman_environment.json');
};

const isUrl = (str) => {
  try {
    const url = new URL(str);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (error) {
    return false;
  }
};

/**
 * Fetches an import source over http(s) and returns the response body as axios parsed it (an object
 * for a JSON response, otherwise a string).
 */
const fetchSourceFromUrl = async (source, options = {}) => {
  try {
    const axiosOptions = {
      timeout: 30000, // 30 second timeout
      maxContentLength: 10 * 1024 * 1024,
      validateStatus: (status) => status >= 200 && status < 300
    };

    // Skip SSL certificate validation if insecure flag is set
    if (options.insecure) {
      console.log(chalk.yellow('Warning: SSL certificate verification is disabled. Use with caution.'));
      axiosOptions.httpsAgent = new (require('https')).Agent({ rejectUnauthorized: false });
    }

    const response = await axios.get(source, axiosOptions);
    return response.data;
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      throw new Error('Request timed out. The server took too long to respond.');
    } else if (error.code === 'CERT_HAS_EXPIRED' || error.code === 'DEPTH_ZERO_SELF_SIGNED_CERT'
      || error.code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
      throw new Error(`SSL Certificate error: ${error.code}. Try using --insecure if you trust this source.`);
    } else if (error.response) {
      throw new Error(`Failed to fetch from URL: ${error.response.status} ${error.response.statusText}`);
    } else if (error.request) {
      throw new Error(`No response received from server. Check the URL and your network connection.`);
    } else {
      throw new Error(`Error fetching URL: ${error.message}`);
    }
  }
};

const readOpenApiFile = async (source, options = {}) => {
  try {
    let content;

    if (isUrl(source)) {
      // Handle URL input
      console.log(chalk.yellow(`Fetching specification from URL: ${source}`));
      content = await fetchSourceFromUrl(source, options);

      // If response is already an object, return it directly
      if (typeof content === 'object' && content !== null) {
        return content;
      }
    } else {
      // Handle file input
      if (!await exists(source)) {
        throw new Error(`File does not exist: ${source}`);
      }
      content = fs.readFileSync(source, 'utf8');
    }

    // If content is a string, try to parse as JSON or YAML
    if (typeof content === 'string') {
      try {
        return JSON.parse(content);
      } catch (jsonError) {
        try {
          return jsyaml.load(content);
        } catch (yamlError) {
          throw new Error('Failed to parse content as JSON or YAML');
        }
      }
    }

    return content;
  } catch (error) {
    // Let the specific error handling from above propagate
    throw error;
  }
};

const readWSDLFile = async (source, options = {}) => {
  try {
    let content;

    if (isUrl(source)) {
      // Handle URL input
      console.log(chalk.yellow(`Fetching WSDL from URL: ${source}`));
      content = await fetchSourceFromUrl(source, options);
    } else {
      // Handle file input
      if (!await exists(source)) {
        throw new Error(`File does not exist: ${source}`);
      }
      content = fs.readFileSync(source, 'utf8');
    }

    // WSDL files are XML, so we return the content as a string
    if (typeof content === 'string') {
      return content;
    }

    throw new Error('WSDL content must be a string');
  } catch (error) {
    // Let the specific error handling from above propagate
    throw error;
  }
};

/**
 * Reads a Postman collection or environment export from a file or http(s) URL.
 */
const readPostmanFile = async (source, options = {}) => {
  let content;

  if (isUrl(source)) {
    console.log(chalk.yellow(`Fetching Postman export from URL: ${source}`));
    content = await fetchSourceFromUrl(source, options);

    if (typeof content === 'object' && content !== null) {
      return content;
    }
  } else {
    if (!await exists(source)) {
      throw new Error(`File does not exist: ${source}`);
    }
    content = fs.readFileSync(source, 'utf8');
  }

  try {
    content = content.replace(/^\uFEFF/, '');
    return JSON.parse(content);
  } catch (error) {
    throw new Error('Failed to parse Postman JSON', { cause: error });
  }
};

const resolveLocalWsdlSchemaRef = async (baseUri, ref) => {
  if (typeof baseUri !== 'string' || !baseUri.length) {
    throw new Error('Invalid base URI for schema resolution');
  }
  if (typeof ref !== 'string' || !ref.length) {
    throw new Error('Invalid schema reference');
  }

  const base = path.isAbsolute(baseUri) ? pathToFileURL(baseUri) : new URL(baseUri);
  const target = new URL(ref, base);

  if (target.protocol !== 'file:' || target.host !== base.host) {
    throw new Error(`Remote schema references are not supported (${ref})`);
  }

  const targetPath = fileURLToPath(target);
  if (!WSDL_SCHEMA_EXTENSIONS.includes(path.extname(targetPath).toLowerCase())) {
    throw new Error(`Schema references must point at a ${WSDL_SCHEMA_EXTENSIONS.join('/')} file (${ref})`);
  }

  const stats = fs.statSync(targetPath);
  if (!stats.isFile()) {
    throw new Error(`Schema reference is not a file: ${targetPath}`);
  }
  if (stats.size > WSDL_MAX_SCHEMA_FILE_SIZE) {
    throw new Error(`Schema file exceeds the ${WSDL_MAX_SCHEMA_FILE_SIZE / (1024 * 1024)}MB limit: ${targetPath}`);
  }

  return {
    text: fs.readFileSync(targetPath, 'utf8'),
    uri: target.href,
    key: pathToFileURL(canonicalPath(targetPath)).href
  };
};

/**
 * Picks the directory a collection is written to: a subdirectory of `output` named after the
 * collection. `output` is created by the writer when missing, but its parent must exist.
 */
const resolveCollectionOutputDir = async (output, collectionName) => {
  const folderName = sanitizeName(collectionName || '');
  if (!validateName(folderName)) {
    throw new Error(`Invalid collection name "${collectionName}": ${validateNameError(folderName)}`);
  }

  const resolvedOutput = path.resolve(output);
  if (await exists(resolvedOutput)) {
    if (!isDirectory(resolvedOutput)) {
      throw new Error(`Output path is not a directory: ${resolvedOutput}`);
    }
  } else if (!await exists(path.dirname(resolvedOutput))) {
    throw new Error(`Parent directory does not exist: ${path.dirname(resolvedOutput)}`);
  }

  return path.join(resolvedOutput, folderName);
};

/**
 * Converts a Postman environment export with the same name check and secret de-duplication as the
 * app's environment importer.
 */
const convertPostmanEnvironment = async (source, { insecure }) => {
  const postmanEnvironment = await readPostmanFile(source, { insecure });
  const environment = postmanToBrunoEnvironment(postmanEnvironment);
  const name = coerceEnvName(environment.name);
  if (name === null) {
    throw new Error('Invalid environment: missing or invalid name');
  }

  return { name, variables: dedupeImportedSecrets(environment.variables) };
};

const importPostmanCollection = async (source, { insecure, preserveScripts, environmentSources = [] }) => {
  const postmanCollection = await readPostmanFile(source, { insecure });
  const { collection, issues } = await postmanToBruno(postmanCollection, {
    preserveScripts,
    logTranslationFailures: false
  });

  for (const environmentSource of environmentSources) {
    const environment = await convertPostmanEnvironment(environmentSource, { insecure });
    const takenNames = collection.environments.map((env) => env.name.toLowerCase());
    const baseName = sanitizeName(environment.name || '');
    if (!validateName(baseName)) {
      throw new Error(`Invalid environment name "${environment.name}": ${validateNameError(baseName)}`);
    }
    const name = generateUniqueName(baseName, (candidate) => takenNames.includes(candidate.toLowerCase()));
    collection.environments.push({ ...environment, name });
  }

  return { collection, issues };
};

const writeBrunoCollection = async (collection, { output, outputFile, collectionFormat = 'opencollection' }) => {
  if (outputFile) {
    // The Postman package report is console output, not part of the collection.
    const collectionToSave = { ...collection };
    delete collectionToSave.packageReport;
    if (collection.environments) {
      collectionToSave.environments = collection.environments.map((env) => ({
        ...env,
        variables: (env.variables || []).map((variable) => (variable.secret ? { ...variable, value: '' } : variable))
      }));
    }
    const outputPath = path.resolve(outputFile);
    fs.writeFileSync(outputPath, JSON.stringify(collectionToSave, null, 2));
    console.log(chalk.green(`Bruno collection saved as JSON to ${outputPath}`));
    return;
  }

  const outputDir = await resolveCollectionOutputDir(output, collection.name);
  await writeCollectionLegacy(collection, outputDir, {
    format: collectionFormat === 'opencollection' ? 'yml' : 'bru'
  });
  console.log(chalk.green(`Bruno collection created at ${outputDir}`));
};

/**
 * Prints what the import produced and returns whether any item was skipped. The package report is
 * informational and never counts as an error.
 */
const reportImport = (collection, issues) => {
  const lines = [formatImportSummary(collection), ...formatImportIssues(issues), ...formatPackageReport(collection.packageReport)];
  lines.forEach((line) => console.log(line));
  return hasImportErrors(issues);
};

const selectAuthScheme = (spec, name) => {
  const schemes = String(spec.swagger).startsWith('2') ? spec.securityDefinitions : spec.components?.securitySchemes;
  const requirements = Array.isArray(spec.security) ? spec.security : [];
  const selected = requirements.find((requirement) =>
    requirement && Object.hasOwn(requirement, name) && Object.keys(requirement).length === 1 && Array.isArray(requirement[name])
  );

  if (typeof name !== 'string' || !name || !selected || !schemes || !Object.hasOwn(schemes, name) || !schemes[name]) {
    throw new Error(`--auth-scheme "${name}" must name a defined standalone alternative in the top-level security list`);
  }

  // Narrow only the global alternatives. Explicit operation security still takes precedence.
  return { ...spec, security: [selected] };
};

const handler = async (argv) => {
  try {
    const { type, source, output, collectionFormat, outputFile, collectionName, insecure, groupBy, authPlacement, authScheme, requestNameSource, preserveScripts, env } = argv;

    if (!type || !IMPORT_TYPES.includes(type)) {
      console.error(chalk.red(`Import type must be one of: ${IMPORT_TYPES.join(', ')}`));
      process.exit(1);
    }

    if (!source) {
      console.error(chalk.red('Source file or URL is required'));
      process.exit(1);
    }

    if (authScheme !== undefined && type !== 'openapi') {
      throw new Error('--auth-scheme is only supported for openapi imports');
    }

    if (type === 'postman' && collectionFormat) {
      throw new Error('--collection-format is not supported for postman; Postman imports are always written as OpenCollection (yml)');
    }

    if (!output && !outputFile) {
      console.error(chalk.red('Either --output or --output-file is required'));
      process.exit(1);
    }

    if (type === 'postman') {
      console.log(chalk.yellow(`Reading Postman collection from ${source}...`));
      const { collection, issues } = await importPostmanCollection(source, {
        insecure,
        preserveScripts,
        environmentSources: env
      });

      if (collectionName) {
        collection.name = collectionName;
      }

      await writeBrunoCollection(collection, { output, outputFile });
      const hasErrors = reportImport(collection, issues);
      if (hasErrors) {
        process.exit(1);
      }
      return;
    }

    let brunoCollection;

    if (type === 'openapi') {
      console.log(chalk.yellow(`Reading OpenAPI specification from ${source}...`));

      const openApiSpec = await readOpenApiFile(source, { insecure });

      if (!openApiSpec) {
        console.error(chalk.red('Failed to parse OpenAPI specification'));
        process.exit(1);
      }

      console.log(chalk.yellow('Converting OpenAPI specification to Bruno format...'));

      const spec = authScheme === undefined ? openApiSpec : selectAuthScheme(openApiSpec, authScheme);
      brunoCollection = openApiToBruno(spec, { groupBy, authPlacement, requestNameSource });
      if (authScheme !== undefined && brunoCollection.root.request.auth.mode === 'none') {
        throw new Error(`--auth-scheme "${authScheme}" is not supported by the OpenAPI importer`);
      }
    } else if (type === 'wsdl') {
      console.log(chalk.yellow(`Reading WSDL from ${source}...`));

      const wsdlContent = await readWSDLFile(source, { insecure });

      if (!wsdlContent) {
        console.error(chalk.red('Failed to read WSDL file'));
        process.exit(1);
      }

      console.log(chalk.yellow('Converting WSDL to Bruno format...'));

      // Convert WSDL to Bruno format
      const wsdlImportOptions = isUrl(source)
        ? {}
        : { uri: path.resolve(source), resolve: resolveLocalWsdlSchemaRef };
      brunoCollection = await wsdlToBruno(wsdlContent, wsdlImportOptions);
    }

    // Override collection name if provided
    if (collectionName) {
      brunoCollection.name = collectionName;
    }

    await writeBrunoCollection(brunoCollection, { output, outputFile, collectionFormat });
  } catch (error) {
    console.error(chalk.red(`Error: ${error.message}`));
    process.exit(1);
  }
};

module.exports = {
  command,
  desc,
  builder,
  handler,
  isUrl,
  readOpenApiFile,
  readWSDLFile,
  resolveLocalWsdlSchemaRef
};
