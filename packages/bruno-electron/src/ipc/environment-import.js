const { parseEnvironmentViaWorker } = require('@usebruno/filestore');

const unescapeMultilineDescription = (value) =>
  value.split('\\\'\\\'\\\'').join('\'\'\'').split('\\\\\'').join('\\\'');

const decodeDescription = (value = '') => value.includes('\n') ? unescapeMultilineDescription(value) : value;

const MAX_ENVIRONMENT_BYTES = 5 * 1024 * 1024;

const parseBruEnvironment = async (event, content) => {
  if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_ENVIRONMENT_BYTES || !content.trim()) {
    throw new Error('Expected a non-empty Bruno environment up to 5 MB');
  }

  let environment;
  try {
    environment = await parseEnvironmentViaWorker(content, { format: 'bru' });
  } catch {
    // Parser diagnostics can include lines containing private environment values.
    throw new Error('Unable to parse Bruno environment');
  }
  // Stacked @description annotations produce unnamed rows before the variable they describe.
  const variables = [];
  const descriptions = [];
  for (const variable of environment.variables || []) {
    const annotations = variable.annotations || [];
    if (!variable.name) {
      if (variable.value !== '' || annotations.length !== 1 || annotations[0].name !== 'description') {
        throw new Error('Expected a named environment variable');
      }
      descriptions.push(decodeDescription(variable.description));
      continue;
    }
    // Secret variables retain all annotations on one row.
    const fragments = annotations.filter((annotation) => annotation.name === 'description');
    if (descriptions.length || fragments.length > 1) {
      for (const fragment of fragments) {
        descriptions.push(decodeDescription(fragment.value ?? ''));
      }
      variable.description = descriptions.join('\n');
      descriptions.length = 0;
    }
    variables.push(variable);
  }
  if (descriptions.length) {
    throw new Error('Expected a named environment variable');
  }
  return { ...environment, variables };
};

module.exports = { parseBruEnvironment };
