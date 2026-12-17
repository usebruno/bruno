import get from 'lodash/get';
import { mockDataFunctions } from '@usebruno/common';
import { PROMPT_VARIABLE_TEXT_PATTERN, splitPathParamNames } from '@usebruno/common/utils';

const CodeMirror = require('codemirror');

const pathFoundInVariables = (path, obj) => {
  const value = get(obj, path);
  return value !== undefined;
};

// Use the same token boundaries for URL highlighting and hover previews.
export const getPathParamTokens = (line, pathParams = {}) => {
  const tokens = [];
  const masked = line.replace(/{{.*?}}/g, (value) => '_'.repeat(value.length));
  const endOfPath = masked.search(/[?#]/);
  const path = endOfPath === -1 ? line : line.slice(0, endOfPath);
  for (const match of path.matchAll(/\/(:[^/=&]+)/g)) {
    let start = match.index;
    const segment = match[1];
    const hasExactName = Object.hasOwn(pathParams, segment.slice(1));
    for (const name of splitPathParamNames(segment, hasExactName)) {
      const end = start + 2 + name.length;
      tokens.push({ name, start, end });
      start = end;
    }
  }
  return tokens;
};

/**
 * Defines a custom CodeMirror mode for Bruno variables highlighting.
 * This function creates a specialized mode that can highlight both Bruno template
 * variables (in the format {{variable}}) and URL path parameters (in the format /:param).
 *
 * @param {Object} _variables - The variables object containing data to validate against
 * @param {string} mode - The base CodeMirror mode to extend (e.g., 'javascript', 'application/json')
 * @param {boolean} highlightPathParams - Whether to highlight URL path parameters
 * @param {boolean} highlightVariables - Whether to highlight template variables
 * @returns {void} - Registers the mode with CodeMirror for later use
 */
export const defineCodeMirrorBrunoVariablesMode = (_variables, mode, highlightPathParams, highlightVariables) => {
  CodeMirror.defineMode('brunovariables', function (config, parserConfig) {
    const { pathParams = {}, ...variables } = _variables || {};
    const variablesOverlay = {
      token: function (stream) {
        if (stream.match('{{', true)) {
          let ch;
          let word = '';
          while ((ch = stream.next()) != null) {
            if (ch === '}' && stream.peek() === '}') {
              stream.eat('}');

              // Prompt variable: starts with '?', no leading/trailing spaces, no braces
              if (PROMPT_VARIABLE_TEXT_PATTERN.test(word)) {
                return `variable-prompt`;
              }

              // Check if it's a mock variable (starts with $) and exists in mockDataFunctions
              const isMockVariable = word.startsWith('$') && mockDataFunctions.hasOwnProperty(word.substring(1));
              const found = isMockVariable || pathFoundInVariables(word, variables);
              const status = found ? 'valid' : 'invalid';
              const randomClass = `random-${(Math.random() + 1).toString(36).substring(9)}`;
              return `variable-${status} ${randomClass}`;
            }
            word += ch;
          }
        }
        stream.skipTo('{{') || stream.skipToEnd();
        return null;
      }
    };

    const urlPathParamsOverlay = {
      startState: () => ({ tokens: [], index: 0 }),
      token: function (stream, state) {
        if (stream.sol()) {
          state.tokens = getPathParamTokens(stream.string, pathParams);
          state.index = 0;
        }
        const token = state.tokens[state.index];
        if (!token) {
          stream.skipToEnd();
          return null;
        }
        if (stream.pos < token.start) {
          stream.pos = token.start;
          return null;
        }
        stream.pos = token.end;
        state.index++;
        const status = pathFoundInVariables(token.name, pathParams) ? 'valid' : 'invalid';
        const randomClass = `random-${(Math.random() + 1).toString(36).substring(9)}`;
        return `variable-${status} ${randomClass}`;
      }
    };

    let baseMode = CodeMirror.getMode(config, parserConfig.backdrop || mode);

    if (highlightVariables) {
      baseMode = CodeMirror.overlayMode(baseMode, variablesOverlay);
    }
    if (highlightPathParams) {
      baseMode = CodeMirror.overlayMode(baseMode, urlPathParamsOverlay);
    }
    return baseMode;
  });
};

export const getCodeMirrorModeBasedOnContentType = (contentType, body) => {
  if (typeof body === 'object') {
    return 'application/ld+json';
  }
  if (!contentType || typeof contentType !== 'string') {
    return 'application/text';
  }

  if (contentType.includes('json')) {
    return 'application/ld+json';
  } else if (contentType.includes('javascript') || contentType.includes('ecmascript')) {
    return 'application/javascript';
  } else if (contentType.includes('image')) {
    return 'application/image';
  } else if (contentType.includes('xml')) {
    return 'application/xml';
  } else if (contentType.includes('html')) {
    return 'application/html';
  } else if (contentType.includes('text')) {
    return 'application/text';
  } else if (contentType.includes('application/edn')) {
    return 'application/xml';
  } else if (contentType.includes('yaml')) {
    return 'application/yaml';
  } else {
    return 'application/text';
  }
};
