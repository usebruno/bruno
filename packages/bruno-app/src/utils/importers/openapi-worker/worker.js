import jsyaml from 'js-yaml';
import { openApiToBruno } from '@usebruno/converters';
import { isOpenApiSpec } from '../openapi-spec';

let parsedSpec = null;

// Same rule as parseFileText when the file type is known; otherwise JSON-looking text is tried as JSON first.
const parseText = (text, isJson) => {
  if (isJson === true) {
    return JSON.parse(text);
  }
  if (isJson === undefined && /^\s*[{[]/.test(text)) {
    try {
      return JSON.parse(text);
    } catch {
      // not JSON after all; YAML below
    }
  }
  return jsyaml.load(text, { schema: jsyaml.JSON_SCHEMA });
};

const parse = ({ text, isJson }) => {
  const data = parseText(text, isJson);
  if (typeof data !== 'object' || data === null) {
    throw new Error('Document root must be an object');
  }
  if (!isOpenApiSpec(data)) {
    return { data };
  }
  parsedSpec = data;
  return { summary: { openapi: data.openapi, swagger: data.swagger, info: { title: data.info.title } } };
};

const convert = ({ spec, text, options }) => {
  const source = spec ?? (text === undefined ? parsedSpec : parseText(text));
  parsedSpec = null;
  const { items, ...collection } = openApiToBruno(source, options);
  try {
    return { collection: { ...collection, itemsJson: JSON.stringify(items) } };
  } catch {
    return { collection: { ...collection, items } };
  }
};

self.onmessage = ({ data: { op, ...message } }) => {
  try {
    self.postMessage(op === 'parse' ? parse(message) : convert(message));
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
