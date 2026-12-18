const { describe, it, expect } = require('@jest/globals');
const path = require('path');
const { findReportPathConflict } = require('../../src/utils/reporter-paths');

describe('findReportPathConflict', () => {
  it('rejects identical paths for different report formats', () => {
    expect(findReportPathConflict({ html: 'report.out', json: 'report.out' })).toEqual({
      firstFormat: 'html',
      secondFormat: 'json',
      outputPath: path.resolve('report.out')
    });
  });

  it('rejects equivalent relative and absolute paths', () => {
    expect(findReportPathConflict({
      json: 'reports/../report.out',
      junit: path.resolve('report.out')
    })).toEqual({
      firstFormat: 'json',
      secondFormat: 'junit',
      outputPath: path.resolve('report.out')
    });
  });

  it('accepts distinct destinations, including equal basenames in different directories', () => {
    expect(findReportPathConflict({
      html: 'html/report.out',
      json: 'json/report.out',
      junit: 'report.xml'
    })).toBeNull();
  });

  it('accepts no reporters, empty destinations and a single reporter', () => {
    expect(findReportPathConflict({})).toBeNull();
    expect(findReportPathConflict({ json: 'report.json', html: '' })).toBeNull();
  });
});
