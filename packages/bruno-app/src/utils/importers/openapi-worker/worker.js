import jsyaml from 'js-yaml';
import { openApiToBruno } from '@usebruno/converters';
import { collectionSchema } from '@usebruno/schema';
import { isOpenApiSpec } from '../openapi-spec';
import { validateItems } from './validate-items';

// Below this many requests and folders, starting validation workers costs more than it saves.
const PARALLEL_MIN_NODES = 2000;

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

const runValidateWorker = (items, indexes) => {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./validate-worker.js', import.meta.url));
    worker.onmessage = ({ data }) => {
      worker.terminate();
      resolve(data);
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message));
    };
    worker.postMessage({ items, indexes });
  });
};

// Validates items across workers, each taking a share of similar size, and joins them back in order.
const validateItemsInParallel = async (items, nodeCounts, workerCount) => {
  const shares = Array.from({ length: workerCount }, () => ({ indexes: [], nodes: 0 }));
  const bySize = items.map((_item, index) => index).sort((a, b) => nodeCounts[b] - nodeCounts[a]);
  for (const index of bySize) {
    const share = shares.reduce((smallest, candidate) => (candidate.nodes < smallest.nodes ? candidate : smallest));
    share.indexes.push(index);
    share.nodes += nodeCounts[index];
  }

  const json = new Array(items.length);
  const results = await Promise.all(shares.map(({ indexes }) => {
    indexes.sort((a, b) => a - b);
    return runValidateWorker(indexes.map((index) => items[index]), indexes).then((result) => ({ ...result, indexes }));
  }));
  const failed = results.filter((result) => result.error).sort((a, b) => a.index - b.index)[0];
  if (failed) {
    return failed;
  }
  for (const result of results) {
    result.indexes.forEach((index, i) => {
      json[index] = result.json[i];
    });
  }
  return { json };
};

const convert = async ({ spec, text, options }) => {
  const source = spec ?? (text === undefined ? parsedSpec : parseText(text));
  parsedSpec = null;
  const { items, ...collection } = openApiToBruno(source, { ...options, validate: false });

  let validated;
  try {
    validated = collectionSchema.validateSync({ ...collection, items: [] });
  } catch (err) {
    throw new Error(`The Collection has an invalid schema: ${err.message}`);
  }
  delete validated.items;

  const nodeCounts = items.map(countNodes);
  const totalNodes = nodeCounts.reduce((sum, count) => sum + count, 0);
  const workerCount = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 1) - 2), items.length);
  const result = typeof Worker !== 'undefined' && workerCount > 1 && totalNodes >= PARALLEL_MIN_NODES
    ? await validateItemsInParallel(items, nodeCounts, workerCount)
    : validateItems(items, items.map((_item, index) => index));
  if (result.error) {
    throw new Error(`The Collection has an invalid schema: ${result.error}`);
  }

  return { collection: { ...validated, itemsJson: `[${result.json.join(',')}]` } };
};

self.onmessage = async ({ data: { op, ...message } }) => {
  try {
    self.postMessage(op === 'parse' ? parse(message) : await convert(message));
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
