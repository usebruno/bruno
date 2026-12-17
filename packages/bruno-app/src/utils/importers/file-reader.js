import { isBrunoVariableDataType } from '@usebruno/common/utils';
import jsyaml from 'js-yaml';
import { BrunoError } from 'utils/common/error';

export const FILE_PARSE_ERROR = 'Failed to parse the file – ensure it is valid JSON or YAML';

/**
 * Parse a File object as JSON or YAML and return the parsed object.
 * Throws with a user-friendly message on parse failure.
 */
export const parseFileAsJsonOrYaml = async (file) => {
  try {
    const text = await file.text();
    let parsed;
    if (file.name.toLowerCase().endsWith('.json')) {
      parsed = JSON.parse(text);
    } else {
      parsed = jsyaml.load(text);
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Document root must be an object');
    }
    return parsed;
  } catch {
    throw new Error(FILE_PARSE_ERROR);
  }
};

export const parseFileText = (text, file) => {
  // Handle WSDL files - return as plain text
  if (file.name.endsWith('.wsdl') || file.type === 'text/xml' || file.type === 'application/xml') {
    return text;
  }

  try {
    if (file.type === 'application/json' || file.name.endsWith('.json')) {
      return JSON.parse(text);
    }

    const parsed = jsyaml.load(text, { schema: jsyaml.JSON_SCHEMA });
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error();
    }
    return parsed;
  } catch {
    throw new Error('Failed to parse the file – ensure it is valid JSON or YAML');
  }
};

const readFileText = (file) => {
  return new Promise((resolve, reject) => {
    const fileReader = new FileReader();
    fileReader.onload = (e) => resolve(e.target.result);
    fileReader.onerror = () => reject(new BrunoError('Unable to read file'));
    fileReader.readAsText(file);
  });
};

const parseEnvironmentFile = async (file) => {
  const fileName = file.name.toLowerCase();
  if (fileName.endsWith('.bru')) {
    if (file.size > 5 * 1024 * 1024) {
      throw new BrunoError('Bruno environment files must be 5 MB or smaller');
    }
    const text = await readFileText(file);
    const environment = await window.ipcRenderer.invoke('renderer:parse-bru-environment', text).catch(() => {
      throw new BrunoError('Unable to parse Bruno environment');
    });

    // The import dialog can save secret placeholders, but not external provider configuration.
    if (environment.externalSecrets) {
      throw new BrunoError('Importing external secret references is not supported');
    }
    const hasCustomAnnotations = environment.variables.some((variable) =>
      variable.annotations?.some(({ name }) => name !== 'description' && !isBrunoVariableDataType(name))
    );
    if (hasCustomAnnotations) {
      throw new BrunoError('Importing custom variable annotations is not supported');
    }
    return { ...environment, name: file.name.replace(/\.bru$/i, '') };
  }

  if (!fileName.endsWith('.json')) {
    throw new BrunoError('Only .json and .bru files are supported');
  }

  const text = await readFileText(file);
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object') {
      throw new Error();
    }
    return parsed;
  } catch {
    throw new BrunoError('Unable to parse JSON');
  }
};

export const readMultipleFiles = async (files) => {
  if (!files || files.length === 0) {
    throw new BrunoError('No files selected');
  }

  const parsedFiles = [];
  const invalidFiles = [];

  for (const file of files) {
    try {
      const content = await parseEnvironmentFile(file);
      parsedFiles.push({ fileName: file.name, filePath: file.path || file.webkitRelativePath || '', content });
    } catch (err) {
      invalidFiles.push({ fileName: file.name, error: err.message });
    }
  }

  return { parsedFiles, invalidFiles };
};
