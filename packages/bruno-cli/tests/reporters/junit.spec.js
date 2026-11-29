const { describe, it, expect } = require('@jest/globals');
const xmlbuilder = require('xmlbuilder');
const fs = require('fs');

const makeJUnitOutput = require('../../src/reporters/junit');

describe('makeJUnitOutput', () => {
  let createStub = jest.fn();

  beforeEach(() => {
    jest.spyOn(xmlbuilder, 'create').mockImplementation(() => {
      return { end: createStub };
    });
    jest.spyOn(fs, 'writeFileSync').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should produce a junit spec object for serialization', () => {
    const results = [
      {
        description: 'description provided',
        name: 'Tests/Suite A',
        test: {
          filename: 'Tests/Suite A.bru'
        },
        request: {
          method: 'GET',
          url: 'https://ima.test'
        },
        assertionResults: [
          {
            lhsExpr: 'res.status',
            rhsExpr: 'eq 200',
            status: 'pass'
          },
          {
            lhsExpr: 'res.status',
            rhsExpr: 'neq 200',
            status: 'fail',
            error: 'expected 200 to not equal 200'
          }
        ],
        runDuration: 1.2345678
      },
      {
        request: {
          method: 'GET',
          url: 'https://imanother.test'
        },
        name: 'Tests/Suite B',
        test: {
          filename: 'Tests/Suite B.bru'
        },
        testResults: [
          {
            lhsExpr: 'res.status',
            rhsExpr: 'eq 200',
            description: 'A test that passes',
            status: 'pass'
          },
          {
            description: 'A test that fails',
            status: 'fail',
            error: 'expected 200 to not equal 200',
            status: 'fail'
          }
        ],
        runDuration: 2.3456789
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.xml');
    expect(createStub).toBeCalled;

    const junit = xmlbuilder.create.mock.calls[0][0];

    expect(junit.testsuites).toBeDefined;
    expect(junit.testsuites.testsuite.length).toBe(2);
    expect(junit.testsuites.testsuite[0].testcase.length).toBe(2);
    expect(junit.testsuites.testsuite[1].testcase.length).toBe(2);

    expect(junit.testsuites.testsuite[0]['@name']).toBe('Tests/Suite A');
    expect(junit.testsuites.testsuite[1]['@name']).toBe('Tests/Suite B');

    expect(junit.testsuites.testsuite[0]['@file']).toBe('Tests/Suite A.bru');
    expect(junit.testsuites.testsuite[1]['@file']).toBe('Tests/Suite B.bru');

    expect(junit.testsuites.testsuite[0]['@tests']).toBe(2);
    expect(junit.testsuites.testsuite[1]['@tests']).toBe(2);

    const testcase = junit.testsuites.testsuite[0].testcase[0];

    expect(testcase['@name']).toBe('res.status eq 200');
    expect(testcase['@status']).toBe('pass');

    const failcase = junit.testsuites.testsuite[0].testcase[1];

    expect(failcase['@name']).toBe('res.status neq 200');
    expect(failcase.failure).toBeDefined;
    expect(failcase.failure[0]['@type']).toBe('failure');
  });

  it('should use the request path as the testcase classname instead of the request url', () => {
    const results = [
      {
        name: '1st API',
        path: 'f1/1st API.bru',
        test: {
          filename: 'f1/1st API.bru'
        },
        request: {
          method: 'GET',
          url: 'https://ima.test'
        },
        testResults: [
          {
            description: 'Status is 200',
            status: 'pass'
          }
        ],
        runDuration: 1.2345678
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.xml');

    const junit = xmlbuilder.create.mock.calls[0][0];
    const testcase = junit.testsuites.testsuite[0].testcase[0];

    expect(testcase['@classname']).toBe('f1/1st API');
  });

  it('should handle request errors', () => {
    const results = [
      {
        description: 'description provided',
        name: 'Tests/Suite A',
        test: {
          filename: 'Tests/Suite A.bru'
        },
        request: {
          method: 'GET',
          url: 'https://ima.test'
        },
        assertionResults: [
          {
            lhsExpr: 'res.status',
            rhsExpr: 'eq 200',
            status: 'fail'
          }
        ],
        runDuration: 1.2345678,
        error: 'timeout of 2000ms exceeded'
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.xml');

    const junit = xmlbuilder.create.mock.calls[0][0];

    expect(createStub).toBeCalled;

    expect(junit.testsuites).toBeDefined;
    expect(junit.testsuites.testsuite.length).toBe(1);
    expect(junit.testsuites.testsuite[0].testcase.length).toBe(1);
    expect(junit.testsuites.testsuite[0]['@file']).toBe('Tests/Suite A.bru');

    const failcase = junit.testsuites.testsuite[0].testcase[0];

    expect(failcase['@name']).toBe('Test suite has no errors');
    expect(failcase.error).toBeDefined;
    expect(failcase.error[0]['@type']).toBe('error');
    expect(failcase.error[0]['@message']).toBe('timeout of 2000ms exceeded');
  });

  it('should include preRequestTestResults and postResponseTestResults in the junit output', () => {
    const results = [
      {
        name: 'Tests/Suite A',
        test: {
          filename: 'Tests/Suite A.bru'
        },
        request: {
          method: 'GET',
          url: 'https://ima.test'
        },
        preRequestTestResults: [
          {
            description: 'A test from Pre Request Script',
            status: 'pass'
          }
        ],
        testResults: [
          {
            description: 'A test from Tests tab',
            status: 'pass'
          }
        ],
        postResponseTestResults: [
          {
            description: 'A test from Post Response Script',
            status: 'pass'
          },
          {
            description: 'A failing test from Post Response Script',
            status: 'fail',
            error: 'expected 200 to equal 404'
          }
        ],
        runDuration: 1.2345678
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.xml');
    expect(createStub).toBeCalled;

    const junit = xmlbuilder.create.mock.calls[0][0];

    expect(junit.testsuites).toBeDefined;
    expect(junit.testsuites.testsuite.length).toBe(1);
    expect(junit.testsuites.testsuite[0].testcase.length).toBe(4);
    expect(junit.testsuites.testsuite[0]['@file']).toBe('Tests/Suite A.bru');
    expect(junit.testsuites.testsuite[0]['@tests']).toBe(4);

    const testcase1 = junit.testsuites.testsuite[0].testcase[0];
    expect(testcase1['@name']).toBe('A test from Pre Request Script');
    expect(testcase1['@status']).toBe('pass');

    const testcase2 = junit.testsuites.testsuite[0].testcase[1];
    expect(testcase2['@name']).toBe('A test from Tests tab');
    expect(testcase2['@status']).toBe('pass');

    const testcase3 = junit.testsuites.testsuite[0].testcase[2];
    expect(testcase3['@name']).toBe('A test from Post Response Script');
    expect(testcase3['@status']).toBe('pass');

    const failcase = junit.testsuites.testsuite[0].testcase[3];
    expect(failcase['@name']).toBe('A failing test from Post Response Script');
    expect(failcase['@status']).toBe('fail');
    expect(failcase.failure).toBeDefined;
    expect(failcase.failure[0]['@type']).toBe('failure');
    expect(failcase.failure[0]['@message']).toBe('expected 200 to equal 404');
  });

  it('should report every request of a single iteration, naming bail only when it is the skip reason', () => {
    const buildExecutedResult = (name, status, error) => ({
      name,
      path: `${name}.yml`,
      test: { filename: `${name}.yml` },
      request: { method: 'GET', url: 'https://api.example.com/users' },
      testResults: [{ description: 'Status is 200', status, error }],
      runDuration: 1.2345678
    });

    const buildSkippedResult = (name, skipReason) => ({
      name,
      path: `${name}.yml`,
      test: { filename: `${name}.yml` },
      request: { method: 'GET', url: 'https://api.example.com/users' },
      status: 'skipped',
      skipped: true,
      ...(skipReason ? { skipReason } : {}),
      assertionResults: [],
      testResults: [],
      runDuration: 0
    });

    const results = [
      buildSkippedResult('1st API'),
      buildExecutedResult('2nd API', 'pass'),
      buildExecutedResult('3rd API', 'fail', 'expected 200 to equal 500'),
      buildSkippedResult('4th API', 'bail')
    ];

    makeJUnitOutput(results, '/tmp/testfile.xml');

    expect(createStub).toHaveBeenCalled();

    const junit = xmlbuilder.create.mock.calls[0][0];
    const suites = junit.testsuites.testsuite;

    expect(suites.length).toBe(4);

    expect(suites[0]).toMatchObject({
      '@name': '1st API',
      '@failures': 0,
      '@skipped': 1,
      '@tests': 0
    });
    expect(suites[0].skipped[0]['@message']).toBe('Request Skipped');
    expect(suites[0].testcase.length).toBe(0);

    expect(suites[1]).toMatchObject({
      '@name': '2nd API',
      '@failures': 0,
      '@skipped': 0,
      '@tests': 1
    });
    expect(suites[1].skipped).toBeUndefined();
    expect(suites[1].testcase.length).toBe(1);

    expect(suites[2]).toMatchObject({
      '@name': '3rd API',
      '@failures': 1,
      '@skipped': 0,
      '@tests': 1
    });
    expect(suites[2].skipped).toBeUndefined();

    expect(suites[3]).toMatchObject({
      '@name': '4th API',
      '@failures': 0,
      '@skipped': 1,
      '@tests': 0
    });
    expect(suites[3].skipped[0]['@message']).toBe(
      'Request skipped due to bail'
    );
    expect(suites[3].testcase.length).toBe(0);
  });

  it('should Split time if no reporterJunitTestcaseTime is provided', () => {
    const results = [
      {
        request: {
          method: 'GET',
          url: 'https://imanother.test'
        },
        name: 'Tests/Suite B',
        test: {
          filename: 'Tests/Suite B.bru'
        },
        testResults: [
          {
            lhsExpr: 'res.status',
            rhsExpr: 'eq 200',
            description: 'A test that passes',
            status: 'pass'
          },
          {
            description: 'A test that fails',
            status: 'fail',
            error: 'expected 200 to not equal 200',
            status: 'fail'
          }
        ],
        runDuration: 2.3456789
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.yml');

    const junit = xmlbuilder.create.mock.calls[0][0];
    const testcase = junit.testsuites.testsuite[0].testcase;

    expect(testcase[0]['@time']).toBe('1.173');
    expect(testcase[1]['@time']).toBe('1.173');
  });

  it('should show total request time if request is provided', () => {
    const results = [
      {
        request: {
          method: 'GET',
          url: 'https://imanother.test'
        },
        name: 'Tests/Suite B',
        test: {
          filename: 'Tests/Suite B.bru'
        },
        testResults: [
          {
            lhsExpr: 'res.status',
            rhsExpr: 'eq 200',
            description: 'A test that passes',
            status: 'pass'
          },
          {
            description: 'A test that fails',
            status: 'fail',
            error: 'expected 200 to not equal 200',
            status: 'fail'
          }
        ],
        runDuration: 2.3456789
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.yml', 'request');

    const junit = xmlbuilder.create.mock.calls[0][0];
    const testcase = junit.testsuites.testsuite[0].testcase;

    expect(testcase[0]['@time']).toBe('2.346');
    expect(testcase[1]['@time']).toBe('2.346');
  });

  it('should split total request time if split is provided', () => {
    const results = [
      {
        request: {
          method: 'GET',
          url: 'https://imanother.test'
        },
        name: 'Tests/Suite B',
        test: {
          filename: 'Tests/Suite B.bru'
        },
        testResults: [
          {
            lhsExpr: 'res.status',
            rhsExpr: 'eq 200',
            description: 'A test that passes',
            status: 'pass'
          },
          {
            description: 'A test that fails',
            status: 'fail',
            error: 'expected 200 to not equal 200',
            status: 'fail'
          }
        ],
        runDuration: 2.3456789
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.yml', 'split');

    const junit = xmlbuilder.create.mock.calls[0][0];
    const testcase = junit.testsuites.testsuite[0].testcase;

    expect(testcase[0]['@time']).toBe('1.173');
    expect(testcase[1]['@time']).toBe('1.173');
  });

  it('suite time remains intact despite selected mode', () => {
    const results = [
      {
        request: {
          method: 'GET',
          url: 'https://imanother.test'
        },
        name: 'Tests/Suite B',
        test: {
          filename: 'Tests/Suite B.bru'
        },
        testResults: [
          {
            lhsExpr: 'res.status',
            rhsExpr: 'eq 200',
            description: 'A test that passes',
            status: 'pass'
          },
          {
            description: 'A test that fails',
            status: 'fail',
            error: 'expected 200 to not equal 200',
            status: 'fail'
          }
        ],
        runDuration: 2.3456789
      }
    ];

    makeJUnitOutput(results, '/tmp/testfile.yml', 'request');
    makeJUnitOutput(results, '/tmp/testfile.yml', 'split');

    const junitRequest = xmlbuilder.create.mock.calls[0][0];
    const junitSplit = xmlbuilder.create.mock.calls[1][0];

    const requestSuite = junitRequest.testsuites.testsuite[0];
    const splitSuite = junitSplit.testsuites.testsuite[0];

    expect(requestSuite['@time']).toBe('2.346');
    expect(splitSuite['@time']).toBe('2.346');
  });
});
