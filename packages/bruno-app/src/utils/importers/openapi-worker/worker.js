import jsyaml from 'js-yaml';
import { openApiToBruno } from '@usebruno/converters';
import { collectionSchema } from '@usebruno/schema';
import { isOpenApiSpec } from '../openapi-spec';
import { splitIntoBatches } from './items-json';
import { validateItems } from './validate-items';

// Below this many requests and folders, starting validation workers costs more than it saves.
const PARALLEL_MIN_NODES = 2000;
// Validation workers take this many requests and folders at a time, so each holds little at once.
const BATCH_NODES = 200;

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

const countNodes = (item) => 1 + (item.items || []).reduce((count, child) => count + countNodes(child), 0);

const invalidSchema = (message) => new Error(`The Collection has an invalid schema: ${message}`);

// Converts the spec and validates the collection shell. Large item lists come back as batches of UTF-8 JSON
// for validation workers, which the caller starts once this worker has ended, so they reuse its memory.
const convert = ({ spec, text, options }) => {
  const source = spec ?? (text === undefined ? parsedSpec : parseText(text));
  parsedSpec = null;
  const { items, ...collection } = openApiToBruno(source, { ...options, validate: false });

  let validated;
  try {
    validated = collectionSchema.validateSync({ ...collection, items: [] });
  } catch (err) {
    throw invalidSchema(err.message);
  }
  delete validated.items;

  const nodeCounts = items.map(countNodes);
  const totalNodes = nodeCounts.reduce((sum, count) => sum + count, 0);
  const workerCount = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 1) - 2), items.length);
  if (workerCount < 2 || totalNodes < PARALLEL_MIN_NODES) {
    const result = validateItems(items);
    if (result.error) {
      throw invalidSchema(result.error);
    }
    return { collection: { ...validated, itemsJson: `[${result.json.join(',')}]` } };
  }

  const encoder = new TextEncoder();
  const batches = splitIntoBatches(nodeCounts, Math.ceil(totalNodes / BATCH_NODES)).map(({ start, end }) => {
    const json = encoder.encode(JSON.stringify(items.slice(start, end)));
    items.fill(null, start, end);
    return { json, start };
  });
  return { collection: validated, batches, workerCount };
};

self.onmessage = ({ data: { op, ...message } }) => {
  try {
    if (op === 'parse') {
      self.postMessage(parse(message));
    } else {
      const result = convert(message);
      self.postMessage(result, (result.batches || []).map(({ json }) => json.buffer));
    }
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
