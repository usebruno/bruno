import { validateItemsJson } from './validate-items';

self.onmessage = ({ data: { json, start } }) => {
  const { error, index, json: validated } = validateItemsJson(json, start);
  if (error) {
    self.postMessage({ invalid: { error, index } });
  } else {
    self.postMessage({ json: validated }, [validated.buffer]);
  }
};
