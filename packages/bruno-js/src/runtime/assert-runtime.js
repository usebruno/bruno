const _ = require('lodash');
const chai = require('chai');
const { nanoid } = require('nanoid');
const Bru = require('../bru');
const { getUnresolvedVariableCollector } = require('../unresolved-variables');
const BrunoRequest = require('../bruno-request');
const { evaluateJsTemplateLiteral, evaluateJsExpression, createResponseParser } = require('../utils');
const { interpolateString } = require('../interpolate-string');
const { executeQuickJsVm } = require('../sandbox/quickjs');

const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const { expect } = chai;
chai.use(require('chai-string'));
chai.use(function (chai, utils) {
  // Custom assertion for checking if a variable is JSON
  chai.Assertion.addProperty('json', function () {
    const obj = this._obj;
    // Use Object.prototype.toString instead of constructor check for cross-realm compatibility.
    // Objects created inside Node's vm.createContext() have a different Object constructor,
    // so obj.constructor === Object fails for objects passed via res.setBody() from scripts.
    // Note: toString check is more permissive than constructor check — custom class instances
    const isJson = typeof obj === 'object' && obj !== null
      && (Array.isArray(obj) || Object.prototype.toString.call(obj) === '[object Object]');

    this.assert(isJson, `expected ${utils.inspect(obj)} to be JSON`, `expected ${utils.inspect(obj)} not to be JSON`);
  });
});

// Custom assertion for JSON Schema validation
const defaultAjv = new Ajv({ allErrors: true });
addFormats(defaultAjv);

const SUPPORTED_SCHEMA_VERSIONS = [
  'http://json-schema.org/draft-07/schema#',
  'http://json-schema.org/draft-07/schema'
];

chai.use(function (chai) {
  chai.Assertion.addMethod('jsonSchema', function (schema, ajvOptions) {
    if (schema && schema.$schema && !SUPPORTED_SCHEMA_VERSIONS.includes(schema.$schema)) {
      this.assert(
        false,
        `Unsupported JSON Schema version: "${schema.$schema}". Bruno currently only supports Draft-07 (http://json-schema.org/draft-07/schema#). Please update your schema to be Draft-07 compatible and remove the $schema property.`,
        `Unsupported JSON Schema version: "${schema.$schema}".`
      );
    }
    let ajv;
    if (ajvOptions) {
      ajv = new Ajv({ allErrors: true, ...ajvOptions });
      addFormats(ajv);
    } else {
      ajv = defaultAjv;
    }
    let validate;
    try {
      validate = ajv.compile(schema);
    } catch (e) {
      this.assert(false, 'JSON schema compile error: ' + e.message, 'JSON schema compile error: ' + e.message);
    }
    const data = this._obj;
    const isValid = validate(data);

    this.assert(
      isValid,
      'expected #{this} to match JSON schema, validation errors: ' + (validate.errors ? JSON.stringify(validate.errors) : 'none'),
      'expected #{this} to not match JSON schema'
    );
  });
});

// Custom assertion for matching regex
chai.use(function (chai, utils) {
  chai.Assertion.addMethod('match', function (regex) {
    const obj = this._obj;
    let match = false;
    if (obj === undefined) {
      match = false;
    } else {
      match = regex.test(obj);
    }

    this.assert(
      match,
      `expected ${utils.inspect(obj)} to match ${regex}`,
      `expected ${utils.inspect(obj)} not to match ${regex}`
    );
  });
});

// Custom assertion for jsonBody (Postman parity)
chai.use(function (chai, utils) {
  // Parse a property path into an array of keys.
  // Handles: dot notation (a.b), numeric brackets (a[0]), quoted brackets (a["b.c"], a['key']),
  // and combinations like data[0]["a.b"].name
  //
  // Examples:
  //   "a.b.c"              -> ["a", "b", "c"]
  //   "items[0].name"      -> ["items", "0", "name"]
  //   'data["a.b"]'        -> ["data", "a.b"]
  //   "matrix[0][1]"       -> ["matrix", "0", "1"]
  //   'nested["x.y"].z'    -> ["nested", "x.y", "z"]
  //   '["say \\"hi\\""]'   -> ["say \"hi\""]
  function parsePath(path) {
    const keys = [];
    let i = 0;
    while (i < path.length) {
      if (path[i] === '.') {
        // Skip dot separator
        i++;
      } else if (path[i] === '[') {
        i++; // skip '['
        if (i < path.length && (path[i] === '\'' || path[i] === '"')) {
          // Quoted key — collect until matching unescaped quote + ']'
          const quote = path[i];
          i++; // skip opening quote
          let key = '';
          while (i < path.length && path[i] !== quote) {
            if (path[i] === '\\' && i + 1 < path.length && path[i + 1] === quote) {
              key += quote;
              i += 2; // skip backslash + escaped quote
            } else {
              key += path[i];
              i++;
            }
          }
          i++; // skip closing quote
          i++; // skip ']'
          keys.push(key);
        } else {
          // Unquoted (numeric) key — collect until ']'
          let key = '';
          while (i < path.length && path[i] !== ']') {
            key += path[i];
            i++;
          }
          i++; // skip ']'
          keys.push(key);
        }
      } else {
        // Bare key — collect until '.', '[', or end
        let key = '';
        while (i < path.length && path[i] !== '.' && path[i] !== '[') {
          key += path[i];
          i++;
        }
        keys.push(key);
      }
    }
    return keys;
  }

  function getNestedValue(obj, path) {
    const keys = parsePath(path);
    let current = obj;
    for (const key of keys) {
      if (current === null || current === undefined || !Object.prototype.hasOwnProperty.call(Object(current), key)) {
        return { found: false };
      }
      current = current[key];
    }
    return { found: true, value: current };
  }

  chai.Assertion.addMethod('jsonBody', function () {
    const obj = this._obj;
    const args = Array.prototype.slice.call(arguments);

    if (args.length === 0) {
      // No args: check body is valid JSON (object or array)
      this.assert(
        typeof obj === 'object' && obj !== null,
        `expected ${utils.inspect(obj)} to be a JSON body (object or array)`,
        `expected ${utils.inspect(obj)} not to be a JSON body`
      );
    } else if (args.length === 1 && typeof args[0] === 'object' && args[0] !== null) {
      // Object arg: deep equality
      this.assert(
        utils.eql(obj, args[0]),
        `expected body to deeply equal ${utils.inspect(args[0])}`,
        `expected body to not deeply equal ${utils.inspect(args[0])}`
      );
    } else if (args.length === 1) {
      // String path: check nested property exists
      const result = getNestedValue(obj, String(args[0]));
      this.assert(
        result.found,
        `expected body to have nested property '${args[0]}'`,
        `expected body to not have nested property '${args[0]}'`
      );
    } else {
      // Path + value: check nested property equals value
      const result = getNestedValue(obj, String(args[0]));
      this.assert(
        result.found && utils.eql(result.value, args[1]),
        `expected body to have nested property '${args[0]}' equal to ${utils.inspect(args[1])}`,
        `expected body to not have nested property '${args[0]}' equal to ${utils.inspect(args[1])}`
      );
    }
  });
});

/**
 * Assertion operators
 *
 * eq          : equal to
 * neq         : not equal to
 * gt          : greater than
 * gte         : greater than or equal to
 * lt          : less than
 * lte         : less than or equal to
 * in          : in
 * notIn       : not in
 * contains    : contains
 * notContains : not contains
 * length      : length
 * matches     : matches
 * notMatches  : not matches
 * startsWith  : starts with
 * endsWith    : ends with
 * between     : between
 * isEmpty     : is empty
 * isNotEmpty  : is not empty
 * isNull      : is null
 * isUndefined : is undefined
 * isDefined   : is defined
 * isTruthy    : is truthy
 * isFalsy     : is falsy
 * isJson      : is json
 * isNumber    : is number
 * isString    : is string
 * isBoolean   : is boolean
 * isArray     : is array
 */
const parseAssertionOperator = (str = '') => {
  if (!str || typeof str !== 'string' || !str.length) {
    return {
      operator: 'eq',
      value: str
    };
  }

  const operators = [
    'eq',
    'neq',
    'gt',
    'gte',
    'lt',
    'lte',
    'in',
    'notIn',
    'contains',
    'notContains',
    'length',
    'matches',
    'notMatches',
    'startsWith',
    'endsWith',
    'between',
    'isEmpty',
    'isNotEmpty',
    'isNull',
    'isUndefined',
    'isDefined',
    'isTruthy',
    'isFalsy',
    'isJson',
    'isNumber',
    'isString',
    'isBoolean',
    'isArray'
  ];

  const unaryOperators = [
    'isEmpty',
    'isNotEmpty',
    'isNull',
    'isUndefined',
    'isDefined',
    'isTruthy',
    'isFalsy',
    'isJson',
    'isNumber',
    'isString',
    'isBoolean',
    'isArray'
  ];

  const [operator, ...rest] = str.trim().split(' ');
  const value = rest.join(' ');

  if (unaryOperators.includes(operator)) {
    return {
      operator,
      value: ''
    };
  }

  if (operators.includes(operator)) {
    return {
      operator,
      value
    };
  }

  return {
    operator: 'eq',
    value: str
  };
};

const isUnaryOperator = (operator) => {
  const unaryOperators = [
    'isEmpty',
    'isNotEmpty',
    'isNull',
    'isUndefined',
    'isDefined',
    'isTruthy',
    'isFalsy',
    'isJson',
    'isNumber',
    'isString',
    'isBoolean',
    'isArray'
  ];

  return unaryOperators.includes(operator);
};

const evaluateJsTemplateLiteralBasedOnRuntime = (literal, context, runtime) => {
  if (runtime === 'quickjs') {
    return executeQuickJsVm({
      script: literal,
      context,
      scriptType: 'template-literal'
    });
  }

  return evaluateJsTemplateLiteral(literal, context);
};

const evaluateJsExpressionBasedOnRuntime = (expr, context, runtime) => {
  if (runtime === 'quickjs') {
    return executeQuickJsVm({
      script: expr,
      context,
      scriptType: 'expression'
    });
  }

  return evaluateJsExpression(expr, context);
};

const evaluateRhsOperand = (rhsOperand, operator, context, runtime, onUnresolved) => {
  if (isUnaryOperator(operator)) {
    return;
  }

  const interpolationContext = {
    globalEnvironmentVariables: context.bru.globalEnvironmentVariables,
    collectionVariables: context.bru.collectionVariables,
    folderVariables: context.bru.folderVariables,
    requestVariables: context.bru.requestVariables,
    runtimeVariables: context.bru.runtimeVariables,
    envVariables: context.bru.envVariables,
    processEnvVars: context.bru.processEnvVars,
    onUnresolved
  };

  // gracefully allow both a,b as well as [a, b]
  if (operator === 'in' || operator === 'notIn') {
    if (rhsOperand.startsWith('[') && rhsOperand.endsWith(']')) {
      rhsOperand = rhsOperand.substring(1, rhsOperand.length - 1);
    }

    return rhsOperand
      .split(',')
      .map((v) =>
        evaluateJsTemplateLiteralBasedOnRuntime(interpolateString(v.trim(), interpolationContext), context, runtime)
      );
  }

  if (operator === 'between') {
    const [lhs, rhs] = rhsOperand
      .split(',')
      .map((v) =>
        evaluateJsTemplateLiteralBasedOnRuntime(interpolateString(v.trim(), interpolationContext), context, runtime)
      );
    return [lhs, rhs];
  }

  // gracefully allow both ^[a-Z] as well as /^[a-Z]/
  if (operator === 'matches' || operator === 'notMatches') {
    if (rhsOperand.startsWith('/') && rhsOperand.endsWith('/')) {
      rhsOperand = rhsOperand.substring(1, rhsOperand.length - 1);
    }

    return interpolateString(rhsOperand, interpolationContext);
  }

  return evaluateJsTemplateLiteralBasedOnRuntime(interpolateString(rhsOperand, interpolationContext), context, runtime);
};

class AssertRuntime {
  constructor(props) {
    this.runtime = props?.runtime || 'quickjs';
  }

  runAssertions(assertions, request, response, envVariables, runtimeVariables, processEnvVars) {
    const globalEnvironmentVariables = request?.globalEnvironmentVariables || {};
    const oauth2CredentialVariables = request?.oauth2CredentialVariables || {};
    const collectionVariables = request?.collectionVariables || {};
    const folderVariables = request?.folderVariables || {};
    const requestVariables = request?.requestVariables || {};
    const enabledAssertions = _.filter(assertions, (a) => a.enabled);
    if (!enabledAssertions.length) {
      return [];
    }

    const promptVariables = request?.promptVariables || {};
    const certsAndProxyConfig = request?.certsAndProxyConfig;
    const onUnresolved = getUnresolvedVariableCollector(request);
    const bru = new Bru({
      runtime: this.runtime,
      envVariables,
      runtimeVariables,
      processEnvVars,
      collectionVariables,
      folderVariables,
      requestVariables,
      globalEnvironmentVariables,
      globalEnvironmentName: request?.globalEnvironmentName,
      promptVariables,
      certsAndProxyConfig,
      requestUrl: request?.url,
      onUnresolved
    });
    const req = new BrunoRequest(request);
    const res = createResponseParser(response);

    const bruContext = {
      bru,
      req,
      res
    };

    const context = {
      ...globalEnvironmentVariables,
      ...collectionVariables,
      ...envVariables,
      ...folderVariables,
      ...requestVariables,
      ...oauth2CredentialVariables,
      ...runtimeVariables,
      ...processEnvVars,
      ...bruContext
    };

    const assertionResults = [];

    // parse assertion operators
    for (const v of enabledAssertions) {
      const lhsExpr = v.name;
      const rhsExpr = v.value;
      const { operator, value: rhsOperand } = parseAssertionOperator(rhsExpr);

      const assertValue = (lhs, rhs) => {
        switch (operator) {
          case 'eq':
            expect(lhs).to.equal(rhs);
            break;
          case 'neq':
            expect(lhs).to.not.equal(rhs);
            break;
          case 'gt':
            expect(lhs).to.be.greaterThan(rhs);
            break;
          case 'gte':
            expect(lhs).to.be.greaterThanOrEqual(rhs);
            break;
          case 'lt':
            expect(lhs).to.be.lessThan(rhs);
            break;
          case 'lte':
            expect(lhs).to.be.lessThanOrEqual(rhs);
            break;
          case 'in':
            expect(lhs).to.be.oneOf(rhs);
            break;
          case 'notIn':
            expect(lhs).to.not.be.oneOf(rhs);
            break;
          case 'contains':
            expect(lhs).to.include(rhs);
            break;
          case 'notContains':
            expect(lhs).to.not.include(rhs);
            break;
          case 'length':
            expect(lhs).to.have.lengthOf(rhs);
            break;
          case 'matches':
            expect(lhs).to.match(new RegExp(rhs));
            break;
          case 'notMatches':
            expect(lhs).to.not.match(new RegExp(rhs));
            break;
          case 'startsWith':
            expect(lhs).to.startWith(rhs);
            break;
          case 'endsWith':
            expect(lhs).to.endWith(rhs);
            break;
          case 'between':
            const [min, max] = rhs;
            expect(lhs).to.be.within(min, max);
            break;
          case 'isEmpty':
            expect(lhs).to.be.empty;
            break;
          case 'isNotEmpty':
            expect(lhs).to.not.be.empty;
            break;
          case 'isNull':
            expect(lhs).to.be.null;
            break;
          case 'isUndefined':
            expect(lhs).to.be.undefined;
            break;
          case 'isDefined':
            expect(lhs).to.not.be.undefined;
            break;
          case 'isTruthy':
            expect(lhs).to.be.true;
            break;
          case 'isFalsy':
            expect(lhs).to.be.false;
            break;
          case 'isJson':
            expect(lhs).to.be.json;
            break;
          case 'isNumber':
            expect(lhs).to.be.a('number');
            break;
          case 'isString':
            expect(lhs).to.be.a('string');
            break;
          case 'isBoolean':
            expect(lhs).to.be.a('boolean');
            break;
          case 'isArray':
            expect(lhs).to.be.a('array');
            break;
          default:
            expect(lhs).to.equal(rhs);
            break;
        }
      };

      try {
        // Only match body paths. A literal key such as res.body["[*]"] is ordinary JavaScript.
        const expression = typeof lhsExpr === 'string' ? lhsExpr.trim() : '';
        const wildcard = /^(res\.body(?:\.[\p{ID_Continue}$]+|\[(?:\d+|"[^"]*"|'[^']*')\])*)\s*\[\*\]/u.exec(expression);
        if (wildcard && wildcard[0] !== expression) {
          throw new Error('The [*] wildcard must be at the end of the response body path');
        }
        // Let the runtime resolve other valid JS accessors, including escaped quotes in keys.
        const arrayPath = expression.startsWith('res.body') && expression.endsWith('[*]')
          ? expression.slice(0, -3).trimEnd()
          : null;
        const lhs = evaluateJsExpressionBasedOnRuntime(arrayPath || lhsExpr, context, this.runtime);
        const rhs = evaluateRhsOperand(rhsOperand, operator, context, this.runtime, onUnresolved);

        if (arrayPath) {
          if (!Array.isArray(lhs)) {
            throw new Error(`Expected ${arrayPath} to be an array`);
          }
          for (let index = 0; index < lhs.length; index++) {
            try {
              assertValue(lhs[index], rhs);
            } catch {
              // Chai's message may include the response value or an interpolated secret.
              throw new Error(`${arrayPath}[${index}] failed ${operator}`);
            }
          }
        } else {
          assertValue(lhs, rhs);
        }

        assertionResults.push({
          uid: nanoid(),
          lhsExpr,
          rhsExpr,
          rhsOperand,
          operator,
          status: 'pass'
        });
      } catch (err) {
        assertionResults.push({
          uid: nanoid(),
          lhsExpr,
          rhsExpr,
          rhsOperand,
          operator,
          status: 'fail',
          error: err.message
        });
      }
    }

    request.assertionResults = assertionResults;

    return assertionResults;
  }
}

module.exports = AssertRuntime;
