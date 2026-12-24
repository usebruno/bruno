import { test, expect } from '../../../playwright';
import { buildCommonLocators } from '../../../pages';

const notification = {
  id: 'e2e-notification',
  title: 'Served by the e2e info mock',
  description: 'Notifications come from the **local** mock during e2e runs.'
};

test.describe('Notifications Modal', () => {
  test('shows notifications from the info service and closes with the close button', async ({ page, appInfo }) => {
    // The app hides notifications dated before the day it records as its install day. Dated a day ahead,
    // so a run that crosses midnight before the app records that day still shows it
    appInfo.setNotifications([{ ...notification, date: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() }]);
    const { notifications } = buildCommonLocators(page);

    try {
      // Opening the modal makes the app fetch notifications again
      await notifications.bell().click();

      await expect(notifications.modal()).toBeVisible();
      await expect(notifications.modalTitle()).toContainText('Notifications');

      await notifications.listItem(notification.title).click();
      await expect(notifications.detailTitle()).toHaveText(notification.title);
      await expect(notifications.detailBody()).toContainText('Notifications come from the local mock during e2e runs.');
      expect(appInfo.requests().length).toBeGreaterThan(0);

      await notifications.closeButton().click();
      await expect(notifications.modal()).not.toBeVisible();
    } finally {
      // The mock and the app are shared by the worker's later specs
      appInfo.setNotifications([]);
    }
  });
});
