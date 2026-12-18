import { openApiToBruno } from '@usebruno/converters';

self.onmessage = ({ data: { spec, options } }) => {
  try {
    self.postMessage({ collection: openApiToBruno(spec, options) });
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
