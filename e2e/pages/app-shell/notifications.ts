import { Page } from '../../playwright';

export const buildNotificationsLocators = (page: Page) => {
  const modal = () => page.locator('.bruno-modal').filter({ has: page.locator('.notif-list') });

  return {
    bell: () => page.getByLabel('Check all Notifications'),
    modal,
    modalTitle: () => modal().locator('.bruno-modal-header-title'),
    closeButton: () => modal().locator('div.bruno-modal-header div.close'),
    listItem: (title: string) => modal().locator('.notif-list li').filter({ hasText: title }),
    detailTitle: () => modal().locator('.notif-detail-title'),
    detailBody: () => modal().locator('.notif-detail-body')
  };
};
