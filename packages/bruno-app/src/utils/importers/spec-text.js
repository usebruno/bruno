import jsyaml from 'js-yaml';

export const isJsonFile = (file) => file.type === 'application/json' || /\.json$/i.test(file.name);

// JSON when `isJson`; otherwise YAML with the JSON schema, so values like dates stay strings. When it isn't known
// whether the text is JSON, JSON-looking text is tried as JSON first.
export const parseSpecText = (text, isJson) => {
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
