import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  closeAllCollections,
  closeAllOpenTabs,
  expectAuthState,
  fillAuthFields,
  openCollectionFromDialog,
  openCollectionSettings,
  openFolderSettings,
  openRequest,
  selectAuthMode,
  selectCollectionPaneTab,
  selectfolderPaneTab,
  selectRequestPaneTab
} from '../../../pages';
import { AUTH_MODE_LABELS, SELECTED_AUTH_MODE_LABELS } from '../../../constants';

const COLLECTION = 'auth-setup-modes';
const REQUEST = 'auth-request';
const FOLDER = 'auth-folder';
const LEVELS = ['request', 'folder', 'collection'] as const;
const SAVE_SHORTCUT = process.platform === 'darwin' ? 'Meta+s' : 'Control+s';

type Case = {
  title: string;
  mode: string;
  selectedMode?: string;
  grantType?: string;
  grantTypeLabel?: string;
  fields: Record<string, string>;
  apiKeyPlacement?: 'Header' | 'Query Params';
};

const cases: Case[] = [
  {
    title: 'TC-154: Setup Basic auth as Auth type for the',
    mode: AUTH_MODE_LABELS.BASIC,
    fields: { Username: 'bruno', Password: 'secret' }
  },
  {
    title: 'TC-152: Setup AWS sig v4 auth type for the',
    mode: AUTH_MODE_LABELS.AWSV4,
    selectedMode: SELECTED_AUTH_MODE_LABELS.AWSV4,
    fields: {
      'Access Key ID': 'AKIAEXAMPLE',
      'Secret Access Key': 'secret',
      'Session Token': 'token',
      'Service': 'execute-api',
      'Region': 'us-east-1'
    }
  },
  {
    title: 'TC-160: Setup Digest auth as Auth type for the',
    mode: AUTH_MODE_LABELS.DIGEST,
    fields: { Username: 'digest-user', Password: 'digest-pass' }
  },
  {
    title: 'TC-156: Setup the WSSE auth as Auth type for the',
    mode: AUTH_MODE_LABELS.WSSE,
    fields: { Username: 'wsse-user', Password: 'wsse-pass' }
  },
  {
    title: 'TC-167: Setup API Key as Auth type for the',
    mode: AUTH_MODE_LABELS.APIKEY,
    fields: { Key: 'x-api-key', Value: 'api-secret' },
    apiKeyPlacement: 'Header'
  },
  {
    title: 'Setup API Key in Query Params as Auth type for the',
    mode: AUTH_MODE_LABELS.APIKEY,
    fields: { Key: 'x-api-key', Value: 'api-secret' },
    apiKeyPlacement: 'Query Params'
  },
  {
    title: 'TC-163: Under OAuth grant type as Authorization code for the',
    mode: AUTH_MODE_LABELS.OAUTH2,
    grantType: 'authorization_code',
    grantTypeLabel: 'Authorization Code',
    fields: {
      'Callback URL': 'http://localhost/callback',
      'Authorization URL': 'http://localhost/authorize',
      'Access Token URL': 'http://localhost/token',
      'Client ID': 'client-id',
      'Client Secret': 'client-secret'
    }
  },
  {
    title: 'TC-164: Under OAuth Grant type as Password credentials for the',
    mode: AUTH_MODE_LABELS.OAUTH2,
    grantType: 'password',
    grantTypeLabel: 'Password Credentials',
    fields: {
      'Access Token URL': 'http://localhost/token',
      'Username': 'oauth-user',
      'Password': 'oauth-pass',
      'Client ID': 'client-id',
      'Client Secret': 'client-secret'
    }
  },
  {
    title: 'TC-165: Under OAuth Grant type as Client credentials for the',
    mode: AUTH_MODE_LABELS.OAUTH2,
    grantType: 'client_credentials',
    grantTypeLabel: 'Client Credentials',
    fields: {
      'Access Token URL': 'http://localhost/token',
      'Client ID': 'client-id',
      'Client Secret': 'client-secret'
    }
  }
];

test.afterEach(async ({ page }) => {
  await closeAllCollections(page);
});

test.describe('Auth mode setup fields', () => {
  for (const authCase of cases) {
    for (const level of LEVELS) {
      const title = level === 'request'
        ? `${authCase.title} [${level}]`
        : `${authCase.title.replace(/^TC-\d+:\s*/, '')} [${level}]`;
      test(title, { tag: '@sanity' }, async ({ page, electronApp, collectionFixturePath }) => {
        const { auth, tabs } = buildCommonLocators(page);

        await test.step(`Open the ${level} Auth tab`, async () => {
          await openCollectionFromDialog(page, electronApp, collectionFixturePath!);
          if (level === 'request') {
            await openRequest(page, COLLECTION, REQUEST);
            await selectRequestPaneTab(page, 'Auth');
          } else if (level === 'folder') {
            await openFolderSettings(page, COLLECTION, FOLDER);
            await selectfolderPaneTab(page, 'auth');
          } else {
            await openCollectionSettings(page, COLLECTION);
            await selectCollectionPaneTab(page, 'auth');
          }
        });

        await test.step('Select the auth mode, fill its fields, save, and close the tab', async () => {
          await selectAuthMode(page, authCase.mode);
          if (authCase.grantType) {
            await auth.oauth2.grantTypeDropdown().click();
            await auth.oauth2.grantTypeOption(authCase.grantType).click();
          }
          if (authCase.apiKeyPlacement === 'Query Params') {
            await auth.apiKey.placementLabel().click();
            await auth.apiKey.placementOption(/Query Params?/).click();
          }
          if (authCase.apiKeyPlacement) {
            await expect(auth.apiKey.placementLabel()).toContainText(authCase.apiKeyPlacement);
          }
          await fillAuthFields(page, authCase.fields);
          await page.keyboard.press(SAVE_SHORTCUT);
          await expect(tabs.draftIndicator()).toBeHidden();
          await closeAllOpenTabs(page);
        });

        await test.step('Reopen the saved Auth settings and check the values', async () => {
          if (level === 'request') {
            await openRequest(page, COLLECTION, REQUEST);
            await selectRequestPaneTab(page, 'Auth');
          } else if (level === 'folder') {
            await openFolderSettings(page, COLLECTION, FOLDER);
            await selectfolderPaneTab(page, 'auth');
          } else {
            await openCollectionSettings(page, COLLECTION);
            await selectCollectionPaneTab(page, 'auth');
          }
          await expectAuthState(page, authCase.selectedMode ?? authCase.mode, authCase.fields);
          if (authCase.grantTypeLabel) {
            await expect(auth.oauth2.grantTypeDropdown()).toContainText(authCase.grantTypeLabel);
          }
          if (authCase.apiKeyPlacement) {
            await expect(auth.apiKey.placementLabel()).toContainText(authCase.apiKeyPlacement);
          }
        });
      });
    }
  }
});
