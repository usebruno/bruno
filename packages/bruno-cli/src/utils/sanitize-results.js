const deleteHeaderIfExists = (headers, header) => {
  Object.keys(headers).forEach((key) => {
    if (key.toLowerCase() === header.toLowerCase()) {
      delete headers[key];
    }
  });
};

const sanitizeResultsForReporter = (results, { skipAllHeaders = false, skipHeaders = [], skipRequestBody = false, skipResponseBody = false } = {}) => {
  if (skipAllHeaders) {
    results.forEach((result) => {
      result.request.headers = {};
      result.response.headers = {};
    });
  }

  if (skipHeaders?.length) {
    results.forEach((result) => {
      if (result.request?.headers) {
        skipHeaders.forEach((header) => {
          deleteHeaderIfExists(result.request.headers, header);
        });
      }
      if (result.response?.headers) {
        skipHeaders.forEach((header) => {
          deleteHeaderIfExists(result.response.headers, header);
        });
      }
    });
  }

  if (skipRequestBody) {
    results.forEach((result) => {
      delete result.request?.data;
    });
  }

  if (skipResponseBody) {
    results.forEach((result) => {
      delete result.response?.data;
    });
  }
};


const getReferencedProcessEnvValues = (requests, processEnvVars) => {
  const references = JSON.stringify(requests || []);
  const names = new Set();
  const variablePattern = /\{\{\s*process\.env\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

  for (const match of references.matchAll(variablePattern)) {
    names.add(match[1]);
  }

  return [...names]
    .map((name) => processEnvVars?.[name])
    .filter((value) => typeof value === 'string' && value.length > 0)
    .sort((a, b) => b.length - a.length);
};

const redactReportValues = (value, sensitiveValues) => {
  if (typeof value === 'string') {
    return sensitiveValues.reduce((result, secret) => result.split(secret).join('********'), value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactReportValues(item, sensitiveValues));
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactReportValues(item, sensitiveValues)])
    );
  }
  return value;
};

module.exports = { sanitizeResultsForReporter, getReferencedProcessEnvValues, redactReportValues };
