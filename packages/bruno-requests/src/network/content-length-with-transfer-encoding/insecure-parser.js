// Node's public option: turns on every lenient parser check for this request, not only Content-Length + Transfer-Encoding
export const applyInsecureParser = (config) => {
  config.insecureHTTPParser = true;
};
