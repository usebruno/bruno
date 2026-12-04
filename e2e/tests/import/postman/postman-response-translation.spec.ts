import { test, expect } from '../../../playwright';
import translateCode from '../../../../packages/bruno-converters/src/utils/postman-to-bruno-translator';

test.describe('Postman response translation', () => {
  test('TC-1462: Verify Status Code & Assertion Variants Under Data-Driven Execution (pm.response.to.be.success)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.success;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.be.within(200, 299)');
  });

  test('TC-1462: Verify Status Code & Assertion Variants Under Data-Driven Execution (pm.response.to.be.redirection)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.redirection;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.be.within(300, 399)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.info)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.info;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.be.within(100, 199)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.accepted)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.accepted;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.equal(202)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.badRequest)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.badRequest;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.equal(400)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.unauthorized)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.unauthorized;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.equal(401)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.forbidden)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.forbidden;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.equal(403)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.notFound)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.notFound;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.equal(404)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.rateLimited)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.rateLimited;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.equal(429)');
  });

  test('TC-1459: Verify New Positive Status Assertions (pm.response.to.be.withBody)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.be.withBody;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toBe('expect(res.getBody()).to.not.equal(undefined);');
  });

  test('TC-1460: Verify Negated .not.be Status Assertions (pm.response.to.not.be.ok)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.not.be.ok;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.not.be.within(200, 299)');
  });

  test('TC-1460: Verify Negated .not.be Status Assertions (pm.response.to.not.be.serverError)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.not.be.serverError;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.not.be.within(500, 599)');
  });

  test('TC-1460: Verify Negated .not.be Status Assertions (pm.response.to.not.be.error)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.not.be.error;';
    const translatedCode = translateCode(code);
    expect(translatedCode).toContain('expect(res.getStatus()).to.not.be.at.least(400)');
  });

  test('TC-1461: Verify Negated .not.have Assertions (Headers & Body) (pm.response.to.not.have.status)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.not.have.status(404);';
    const translatedCode = translateCode(code);
    expect(translatedCode).toBe('expect(res.getStatus()).to.not.equal(404);');
  });

  test('TC-1461: Verify Negated .not.have Assertions (Headers & Body) (pm.response.to.not.have.header)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.not.have.header("X-Error");';
    const translatedCode = translateCode(code);
    expect(translatedCode).toBe('expect(res.getHeaders()).to.not.have.property("X-Error".toLowerCase());');
  });

  test('TC-1461: Verify Negated .not.have Assertions (Headers & Body) (pm.response.to.not.have.body)', { tag: '@sanity' }, () => {
    const code = 'pm.response.to.not.have.body("error");';
    const translatedCode = translateCode(code);
    expect(translatedCode).toBe('expect(res.getBody()).to.not.equal("error");');
  });
});
