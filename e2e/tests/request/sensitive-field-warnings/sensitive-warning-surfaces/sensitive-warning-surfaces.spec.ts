import { test, expect } from '../../../../playwright';
import {
  buildCommonLocators,
  closeAllTabs,
  dismissModalIfOpen,
  openCollectionSettings,
  openFolderSettings,
  openRequest,
  selectAuthMode,
  selectCollectionPaneTab,
  selectfolderPaneTab,
  selectRequestPaneTab,
  setApiKeyValue,
  writeCollectionProxyField,
  writeFieldValue
} from '../../../../pages';
import { AUTH_MODE_LABELS } from '../../../../constants';

const COLLECTION_NAME = 'sensitive-warning-surfaces';
const FOLDER_NAME = 'api';
const PLAINTEXT_WARNING = 'Store sensitive info as a secret variable or in a .env file';
const PLAIN_SECRET = 'raw-secret';

test.describe('Sensitive field warnings on folder, protocol, AWS, and proxy', () => {
  test.afterEach(async ({ page }) => {
    await dismissModalIfOpen(page);
    await closeAllTabs(page);
  });

  test('TC-8431: shows the sensitive data warning on the API Key value at folder and collection level', async ({
    pageWithUserData: page
  }) => {
    const { codeMirror, paneTabs } = buildCommonLocators(page);

    await openFolderSettings(page, COLLECTION_NAME, FOLDER_NAME);
    await selectfolderPaneTab(page, 'auth');

    await test.step('Type a plain value in the folder API Key value', async () => {
      await selectAuthMode(page, AUTH_MODE_LABELS.APIKEY);
      await writeFieldValue(page, 'Value', PLAIN_SECRET);
    });

    await test.step('Verify the folder API Key value shows a warning', async () => {
      await expect(codeMirror.sensitiveWarningIn(paneTabs.folderSettingsContent(), 'apikey-value')).toBeVisible();
    });

    await openCollectionSettings(page, COLLECTION_NAME);
    await selectCollectionPaneTab(page, 'auth');

    await test.step('Type a plain value in the collection API Key value', async () => {
      await selectAuthMode(page, AUTH_MODE_LABELS.APIKEY);
      await writeFieldValue(page, 'Value', PLAIN_SECRET);
    });

    await test.step('Verify the collection API Key value shows a warning', async () => {
      await expect(codeMirror.sensitiveWarningIn(paneTabs.collectionSettingsContent(), 'apikey-value')).toBeVisible();
    });
  });

  test('TC-8432: shows the sensitive data warning on the API Key value for WebSocket and gRPC requests', async ({
    pageWithUserData: page
  }) => {
    const { codeMirror, request } = buildCommonLocators(page);

    await openRequest(page, COLLECTION_NAME, 'socket');
    await setApiKeyValue(page, PLAIN_SECRET);

    await test.step('Verify the WebSocket API Key value shows a warning', async () => {
      await expect(codeMirror.sensitiveWarningIn(request.pane(), 'apikey-value')).toBeVisible();
    });

    await openRequest(page, COLLECTION_NAME, 'rpc');
    await setApiKeyValue(page, PLAIN_SECRET);

    await test.step('Verify the gRPC API Key value shows a warning', async () => {
      await expect(codeMirror.sensitiveWarningIn(request.pane(), 'apikey-value')).toBeVisible();
    });
  });

  test('TC-8433: shows the sensitive data warning on the AWS Signature V4 session token with a plain value', async ({
    pageWithUserData: page
  }) => {
    const { codeMirror, request } = buildCommonLocators(page);

    await openRequest(page, COLLECTION_NAME, 'signed');
    await selectRequestPaneTab(page, 'Auth');

    await test.step('Type a plain value in Session Token', async () => {
      await selectAuthMode(page, AUTH_MODE_LABELS.AWSV4);
      await writeFieldValue(page, 'Session Token', 'raw-session-token');
    });

    await test.step('Verify the session token warning tooltip', async () => {
      const warning = codeMirror.sensitiveWarningIn(request.pane(), 'awsv4-session-token');

      await expect(warning).toBeVisible();
      await warning.hover();
      await expect(codeMirror.sensitiveTooltip(PLAINTEXT_WARNING)).toBeVisible();
    });
  });

  test('TC-8434: shows the sensitive data warning on the collection proxy password with a plain value', async ({
    pageWithUserData: page
  }) => {
    const { codeMirror, collectionProxy, paneTabs } = buildCommonLocators(page);

    await openCollectionSettings(page, COLLECTION_NAME);
    await selectCollectionPaneTab(page, 'proxy');

    await test.step('Turn the proxy on and enable authentication', async () => {
      await collectionProxy.mode('Custom').check();
      await collectionProxy.authCheckbox().check();
    });

    await test.step('Verify the username and password fields are shown', async () => {
      await expect(collectionProxy.field('username')).toBeVisible();
      await expect(collectionProxy.field('password')).toBeVisible();
    });

    await test.step('Type a plain value in Password', async () => {
      await writeCollectionProxyField(page, 'password', 'raw-proxy-password');
    });

    await test.step('Verify the proxy password shows a warning', async () => {
      await expect(codeMirror.sensitiveWarningIn(paneTabs.collectionSettingsContent(), 'proxy-password')).toBeVisible();
    });
  });
});
