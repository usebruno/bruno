import { test, expect } from '../../../playwright';
import { buildCommonLocators, openCollection, openRequest, sendRequest } from '../../../pages';

test('Custom filters non-standard methods in the Network tab', async ({ pageWithUserData: page }) => {
  const { devtools } = buildCommonLocators(page);
  const custom = devtools.methodOption('Custom');
  const purge = devtools.networkRows().filter({ hasText: 'PURGE' });

  await test.step('Send a custom request and check its method in the network history', async () => {
    await openCollection(page, 'network-log-scroll');
    await openRequest(page, 'network-log-scroll', 'custom-method');
    await sendRequest(page, 200);
    await devtools.trigger().click();
    await devtools.networkTab().click();
    await expect(purge).toBeVisible();
  });

  await test.step('Check the count and toggle the custom request off and on', async () => {
    await devtools.networkFilter().click();
    await expect(custom).toContainText('(1)');
    await custom.click();
    await expect(purge).toHaveCount(0);
    await custom.click();
    await expect(purge).toBeVisible();
  });
});
