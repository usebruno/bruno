import { test, Page } from '../../playwright';
import { buildCollectionSettingsPanelLocators } from '../collection/settings';
import { buildPreferencesLocators } from '../app-shell/preferences';

/**
 * Locators for the guidance shown when a request fails the TLS handshake because a
 * client certificate is missing or rejected.
 */
export const buildClientCertificateErrorLocators = (page: Page) => ({
  card: () => page.getByTestId('client-certificate-error'),
  title: () => page.getByTestId('client-certificate-error-title'),
  message: () => page.getByTestId('client-certificate-error-message'),
  rawError: () => page.getByTestId('client-certificate-error-details'),
  openCollectionSettingsButton: () => page.getByTestId('client-certificate-open-collection-settings'),
  openPreferencesButton: () => page.getByTestId('client-certificate-open-preferences')
});

export const openCollectionClientCertificatesFromError = async (page: Page) => {
  await test.step('Open Collection Client Certificates from the TLS error', async () => {
    await buildClientCertificateErrorLocators(page).openCollectionSettingsButton().click();
    await buildCollectionSettingsPanelLocators(page).clientCertSaveBtn().waitFor({ state: 'visible' });
  });
};

export const openPreferencesClientCertificatesFromError = async (page: Page) => {
  await test.step('Open Preferences Client Certificates from the TLS error', async () => {
    await buildClientCertificateErrorLocators(page).openPreferencesButton().click();
    await buildPreferencesLocators(page).openTab().waitFor({ state: 'visible' });
  });
};
