import { test, expect } from '../../../playwright';
import * as path from 'path';
import { openApiSpecFromDialog, openApiSpecSidebarItem } from '../../../pages/api-spec';
import { SPEC_PREVIEW_ERRORS } from '../../../../packages/bruno-app/src/components/ApiSpecPanel/constants';
import { INVALID_EXTENSION_MESSAGE } from '../../../../packages/bruno-electron/src/app/apiSpecs';

test.describe('API Spec Panel - open & preview validation', () => {
  test.beforeAll(async ({ electronApp }) => {
    await electronApp.evaluate(({ dialog }) => {
      (dialog as any).__savedShowOpenDialog = dialog.showOpenDialog;
    });
  });

  test.afterAll(async ({ electronApp }) => {
    await electronApp.evaluate(({ dialog }) => {
      dialog.showOpenDialog = (dialog as any).__savedShowOpenDialog;
      delete (dialog as any).__savedShowOpenDialog;
    });
  });

  test('Reject a file with an unsupported extension', async ({ page, electronApp }) => {
    const openApiFile = path.resolve(__dirname, 'fixtures', 'openapi-invalid-extension.txt');
    await openApiSpecFromDialog(page, electronApp, openApiFile);
    await expect(
      page.getByText(INVALID_EXTENSION_MESSAGE)
    ).toBeVisible();
  });

  test('Show the empty-spec message when opening an empty file', async ({ page, electronApp }) => {
    const openApiFile = path.resolve(__dirname, 'fixtures', 'openapi-empty.yaml');
    await openApiSpecFromDialog(page, electronApp, openApiFile);
    await openApiSpecSidebarItem(page, 'openapi-empty');
    await expect(page.getByText(SPEC_PREVIEW_ERRORS.EMPTY)).toBeVisible();
  });

  test('Show a parse error when opening malformed YAML', async ({ page, electronApp }) => {
    const openApiFile = path.resolve(__dirname, 'fixtures', 'openapi-malformed.yaml');
    await openApiSpecFromDialog(page, electronApp, openApiFile);
    await openApiSpecSidebarItem(page, 'openapi-malformed');
    await expect(
      page.getByText(SPEC_PREVIEW_ERRORS.INVALID_YAML_JSON)
    ).toBeVisible();
  });

  test('Show a parse error when opening malformed JSON', async ({ page, electronApp }) => {
    const openApiFile = path.resolve(__dirname, 'fixtures', 'openapi-broken.json');
    await openApiSpecFromDialog(page, electronApp, openApiFile);
    await openApiSpecSidebarItem(page, 'openapi-broken');
    await expect(
      page.getByText(SPEC_PREVIEW_ERRORS.INVALID_YAML_JSON)
    ).toBeVisible();
  });

  test('Show a spec error when the file parses but is not a valid OpenAPI document', async ({ page, electronApp }) => {
    const openApiFile = path.resolve(__dirname, 'fixtures', 'openapi-missing-info.yaml');

    await openApiSpecFromDialog(page, electronApp, openApiFile);
    await openApiSpecSidebarItem(page, 'openapi-missing-info');
    // Parses as an object but lacks the openapi/swagger + info contract, so it must fail
    // fast with a precise message rather than falling through to the preview timeout.
    await expect(
      page.getByText(SPEC_PREVIEW_ERRORS.INVALID_OPENAPI)
    ).toBeVisible();
  });

  test('Render a spec whose paths live in a referenced file', async ({ page, electronApp }) => {
    const openApiFile = path.resolve(__dirname, 'fixtures', 'openapi-multifile.yaml');
    await openApiSpecFromDialog(page, electronApp, openApiFile);
    await openApiSpecSidebarItem(page, 'Multi File API');
    // "Hello endpoint" lives only in openapi-multifile-endpoint.yaml, so a preview showing it
    // proves the referenced file was resolved relative to the spec and not to the app's resources.
    await expect(page.getByText('Hello endpoint').first()).toBeVisible();
    await expect(page.getByText(/Could not resolve reference/i)).toHaveCount(0);
  });

  test('Render a valid spec without any preview error', async ({ page, electronApp }) => {
    const openApiFile = path.resolve(__dirname, 'fixtures', 'openapi-simple.json');
    await openApiSpecFromDialog(page, electronApp, openApiFile);
    await openApiSpecSidebarItem(page, 'Simple Test API');
    // Panel opens for the valid spec (filename shown in the header) and no preview error appears
    await expect(page.getByTestId('request-tab-api-spec').getByText('openapi-simple.json')).toBeVisible();
    await expect(page.getByText(/Unable to render preview/i)).toHaveCount(0);
  });
});
