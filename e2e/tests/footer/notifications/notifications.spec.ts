import { test, expect } from '../../../playwright';
import { buildCommonLocators } from '../../../pages';

const notification = {
  id: 'e2e-notification',
  title: 'Served by the e2e info mock',
  description: 'Notifications come from the **local** mock during e2e runs.',
  // The app hides notifications dated before it was installed, which for a test profile is today
  date: new Date().toISOString()
};

test.describe('Notifications Modal', () => {
  test('shows notifications from the info service and closes with the close button', async ({ page, appInfo }) => {
    appInfo.setNotifications([notification]);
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
