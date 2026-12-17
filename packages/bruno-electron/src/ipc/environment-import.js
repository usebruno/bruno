const { parseEnvironment } = require('@usebruno/filestore');

const MAX_ENVIRONMENT_BYTES = 5 * 1024 * 1024;

const parseBruEnvironment = async (event, content) => {
  if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_ENVIRONMENT_BYTES || !content.trim()) {
    throw new Error('Expected a non-empty Bruno environment up to 5 MB');
  }

  let environment;
  try {
    environment = await parseEnvironment(content, { format: 'bru' });
  } catch {
    // Parser diagnostics can include lines containing private environment values.
    throw new Error('Unable to parse Bruno environment');
  }
  // Stacked @description annotations produce unnamed rows before the variable they describe.
  const variables = [];
  const descriptions = [];
  for (const variable of environment.variables || []) {
    if (!variable.name && variable.description !== undefined) {
      descriptions.push(variable.description);
      continue;
    }
    if (descriptions.length) {
      descriptions.push(variable.description);
      variable.description = descriptions.join('\n');
      descriptions.length = 0;
    }
    variables.push(variable);
  }
  return { ...environment, variables };
};

module.exports = { parseBruEnvironment };
