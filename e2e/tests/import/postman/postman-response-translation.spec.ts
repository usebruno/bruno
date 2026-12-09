import * as path from 'node:path';
import { test, expect, type Page } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, importCollection, readScriptContent } from '../../../pages';

const collectionFile = path.resolve(__dirname, 'fixtures', 'postman-status-assertions.json');
const collectionName = 'Postman Status Assertions';

const importAndReadPostResponseScript = (page: Page, destination: string, requestName: string) =>
  test.step(`Import "${collectionName}" and read the post-response script of "${requestName}"`, async () => {
    const { sidebar } = buildCommonLocators(page);
    await importCollection(page, collectionFile, destination, { expectedCollectionName: collectionName });
    await sidebar.request(requestName).click();
    return readScriptContent(page, 'post-response');
  });
  const { sidebar } = buildCommonLocators(page);
  await importCollection(page, collectionFile, destination, { expectedCollectionName: collectionName });
  return test.step(`Open "${requestName}" and read its post-response script`, async () => {
    await sidebar.request(requestName).click();
    return readScriptContent(page, 'post-response');
  });
};

test.describe('Postman response status assertions', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-1459: Verify positive status and body assertions are translated', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const script = await importAndReadScript(page, await createTmpDir(), 'Positive status assertions');

    await test.step('Verify the positive status and body assertions are translated', async () => {
      expect(script).toBe([
        'expect(res.getStatus()).to.be.within(100, 199);',
        'expect(res.getStatus()).to.equal(202);',
        'expect(res.getStatus()).to.equal(400);',
        'expect(res.getStatus()).to.equal(401);',
        'expect(res.getStatus()).to.equal(403);',
        'expect(res.getStatus()).to.equal(404);',
        'expect(res.getStatus()).to.equal(429);',
        'expect(res.getBody()).to.not.equal(undefined);'
      ].join('\n'));
    });
  });

  test('TC-1460: Verify negated .not.be status assertions are translated', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const script = await importAndReadScript(page, await createTmpDir(), 'Negated status assertions');

    await test.step('Verify the negated status assertions are translated', async () => {
      expect(script).toBe([
        'expect(res.getStatus()).to.not.be.within(200, 299);',
        'expect(res.getStatus()).to.not.be.at.least(400);',
        'expect(res.getStatus()).to.not.be.within(500, 599);'
      ].join('\n'));
    });
  });

  test('TC-1461: Verify negated .not.have status, header and body assertions are translated', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const script = await importAndReadScript(page, await createTmpDir(), 'Negated status header and body assertions');

    await test.step('Verify the negated status, header, and body assertions are translated', async () => {
      expect(script).toBe([
        'expect(res.getStatus()).to.not.equal(404);',
        'expect(res.getHeaders()).to.not.have.property("X-Error".toLowerCase());',
        'expect(res.getBody()).to.not.equal("error");'
      ].join('\n'));
    });
  });

  test('TC-1462: Verify success and redirection status assertions are translated', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const script = await importAndReadScript(page, await createTmpDir(), 'Success and redirection assertions');

    await test.step('Verify the success and redirection assertions are translated', async () => {
      expect(script).toBe([
        'expect(res.getStatus()).to.be.within(200, 299);',
        'expect(res.getStatus()).to.be.within(300, 399);'
      ].join('\n'));
    });
  });
});
