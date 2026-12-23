import { test, expect } from '../../../../../playwright';
import { setSandboxMode, openRequest, buildCommonLocators } from '../../../../../pages';
import {
  buildClientCertificateErrorLocators,
  openCollectionClientCertificatesFromError,
  openPreferencesClientCertificatesFromError
} from '../../../../../pages/response/client-certificate-error';
import { buildPreferencesLocators } from '../../../../../pages/app-shell/preferences';
import { buildPaneTabsLocators } from '../../../../../pages/shared-ui/pane-tabs';

const COLLECTION = 'client-certs-disabled-bru';

// The collection's `localhost` certificate is flagged `disabled: true`, so Bruno withholds it and
// the mTLS server rejects the handshake. The response pane turns that raw TLS failure into
// guidance that links to both places a certificate can be added or enabled.
test.describe('client certificate error guidance', () => {
  test.describe.configure({ timeout: 60_000 });

  test('explains that a certificate is required and opens both certificate settings', async ({
    pageWithUserData: page
  }) => {
    const locators = buildCommonLocators(page);
    const errorLocators = buildClientCertificateErrorLocators(page);

    await setSandboxMode(page, COLLECTION, 'developer');
    await openRequest(page, COLLECTION, 'https-developer');

    await test.step('Send request and assert the friendly guidance', async () => {
      await locators.request.sendButton().click();
      await expect(errorLocators.card()).toHaveAttribute('data-issue', 'certificate-required', { timeout: 30000 });
      await expect(errorLocators.title()).toHaveText('Client certificate required');
      await expect(errorLocators.message()).toContainText('none is enabled for this host');
      await expect(errorLocators.rawError()).toContainText(/TLSV1_ALERT_CERTIFICATE_REQUIRED/i);
    });

    await openCollectionClientCertificatesFromError(page);
    await expect(buildPaneTabsLocators(page).collectionSettingsTab('clientCert')).toContainClass('active');

    await test.step('Return to the failed request response', async () => {
      await locators.tabs.requestTab('https-developer').click();
      await expect(errorLocators.card()).toBeVisible();
    });

    await openPreferencesClientCertificatesFromError(page);
    await expect(buildPreferencesLocators(page).tab('Client Certificates')).toContainClass('active');
  });
});
