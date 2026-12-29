// HTTPSnippet's Python Requests target renders JSON bodies (and form payloads) with
// its own `literalRepresentation`, which writes string values and keys almost verbatim:
// it only escapes double quotes in values. A line break inside a JSON string therefore
// ends up as a real line break inside a Python string literal (SyntaxError), a backslash
// or tab is emitted raw, and a double quote in a key closes the key early.
// See https://github.com/usebruno/bruno/issues/4891.
//
// This mirrors that function's layout exactly and only changes how strings are escaped,
// so snippets without special characters stay byte-for-byte the same.

const SIMPLE_ESCAPES = {
  '\\': '\\\\',
  '"': '\\"',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t'
};

const escapePythonString = (value) => value.replace(/[\\"\u0000-\u001f\u007f]/g, (char) => {
  if (Object.prototype.hasOwnProperty.call(SIMPLE_ESCAPES, char)) {
    return SIMPLE_ESCAPES[char];
  }
  return `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`;
});

const pythonString = (value) => `"${escapePythonString(value)}"`;

const concatValues = (concatType, values, pretty, indentation, indentLevel) => {
  const currentIndent = indentation.repeat(indentLevel);
  const closingBraceIndent = indentation.repeat(indentLevel - 1);
  const join = pretty ? `,\n${currentIndent}` : ', ';
  const openingBrace = concatType === 'object' ? '{' : '[';
  const closingBrace = concatType === 'object' ? '}' : ']';

  if (pretty) {
    return `${openingBrace}\n${currentIndent}${values.join(join)}\n${closingBraceIndent}${closingBrace}`;
  }

  if (concatType === 'object' && values.length > 0) {
    return `${openingBrace} ${values.join(join)} ${closingBrace}`;
  }

  return `${openingBrace}${values.join(join)}${closingBrace}`;
};

const pythonLiteralRepresentation = (value, opts, indentLevel) => {
  indentLevel = indentLevel === undefined ? 1 : indentLevel + 1;

  switch (Object.prototype.toString.call(value)) {
    case '[object Number]':
      return String(value);
    case '[object Array]': {
      let pretty = false;
      const valuesRepresentation = value.map((v) => {
        if (Object.prototype.toString.call(v) === '[object Object]') {
          pretty = Object.keys(v).length > 1;
        }
        return pythonLiteralRepresentation(v, opts, indentLevel);
      });
      return concatValues('array', valuesRepresentation, pretty, opts.indent, indentLevel);
    }
    case '[object Object]': {
      const keyValuePairs = [];
      for (const key in value) {
        keyValuePairs.push(`${pythonString(key)}: ${pythonLiteralRepresentation(value[key], opts, indentLevel)}`);
      }
      return concatValues('object', keyValuePairs, opts.pretty && keyValuePairs.length > 1, opts.indent, indentLevel);
    }
    case '[object Null]':
      return 'None';
    case '[object Boolean]':
      return value ? 'True' : 'False';
    default:
      if (value === null || value === undefined) {
        return '';
      }
      return pythonString(value.toString());
  }
};

// Reproduce HTTPSnippet's own (under-escaped) rendering so the generated snippet can be
// located and replaced without importing httpsnippet's private dist helper.
const upstreamPythonLiteralRepresentation = (value, opts, indentLevel) => {
  indentLevel = indentLevel === undefined ? 1 : indentLevel + 1;

  switch (Object.prototype.toString.call(value)) {
    case '[object Number]':
      return String(value);
    case '[object Array]': {
      let pretty = false;
      const valuesRepresentation = value.map((v) => {
        if (Object.prototype.toString.call(v) === '[object Object]') {
          pretty = Object.keys(v).length > 1;
        }
        return upstreamPythonLiteralRepresentation(v, opts, indentLevel);
      });
      return concatValues('array', valuesRepresentation, pretty, opts.indent, indentLevel);
    }
    case '[object Object]': {
      const keyValuePairs = [];
      for (const key in value) {
        keyValuePairs.push(`"${key}": ${upstreamPythonLiteralRepresentation(value[key], opts, indentLevel)}`);
      }
      return concatValues('object', keyValuePairs, opts.pretty && keyValuePairs.length > 1, opts.indent, indentLevel);
    }
    case '[object Null]':
      return 'None';
    case '[object Boolean]':
      return value ? 'True' : 'False';
    default:
      if (value === null || value === undefined) {
        return '';
      }
      return `"${value.toString().replace(/"/g, '\\"')}"`;
  }
};

const replacePythonRequestsJsonPayload = (snippet, jsonObj) => {
  const pythonOpts = { indent: '    ', pretty: true };
  const upstreamLiteral = upstreamPythonLiteralRepresentation(jsonObj, pythonOpts);
  const payloadAssignment = 'payload = ' + upstreamLiteral;

  if (!upstreamLiteral || !snippet.includes(payloadAssignment)) {
    return snippet;
  }

  return snippet.replace(payloadAssignment, () => 'payload = ' + pythonLiteralRepresentation(jsonObj, pythonOpts));
};

export {
  pythonLiteralRepresentation,
  replacePythonRequestsJsonPayload
};
