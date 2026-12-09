import { Page, test } from '../../playwright';

export type CookieInput = {
  domain: string;
  key: string;
  value: string;
};

export const buildCookiesLocators = (page: Page) => {
  const modal = () => page.getByTestId('cookies-modal');
  const domainItem = (domain: string) =>
    modal().getByTestId('cookie-domain-group').filter({ has: page.getByTestId('cookie-domain-name').getByText(domain, { exact: true }) });
  const cookieRow = (domain: string, key: string) =>
    domainItem(domain).getByTestId('cookie-row').filter({ has: page.getByTestId('cookie-key').getByText(key, { exact: true }) });

  const cookieFormModal = () => page.getByTestId('cookie-form-modal');
  const deleteCookieModal = () => page.getByTestId('delete-cookie-modal');

  return {
    statusBarTrigger: () => page.getByRole('button', { name: 'Open Cookies' }),
    modal,
    title: () => modal().getByTestId('modal-title'),
    addCookieButton: () =>
      modal().getByTestId('cookies-header-add-button').or(modal().getByTestId('cookies-empty-state-add-button'))
    emptyStateAddButton: () => modal().getByTestId('cookies-empty-state-add-button'),
    headerAddButton: () => modal().getByTestId('cookies-header-add-button'),
    closeButton: () => modal().getByTestId('modal-close-button'),
    domain: (domain: string) => domainItem(domain).getByTestId('cookie-domain'),
    cookieRow,
    cookieValue: (domain: string, key: string) => cookieRow(domain, key).getByTestId('cookie-value'),
      value: (domain: string, key: string) => cookieRow(domain, key).getByTestId('cookie-value')
    },
    editCookieButton: (domain: string, key: string) => cookieRow(domain, key).getByTestId('cookie-edit-button'),
    deleteCookieButton: (domain: string, key: string) => cookieRow(domain, key).getByTestId('cookie-delete-button'),
    emptyState: () => modal().getByTestId('cookies-empty-state'),
    cookieForm: {
      modal: cookieFormModal,
      domainInput: () => cookieFormModal().getByTestId('cookie-domain-input'),
      keyInput: () => cookieFormModal().getByTestId('cookie-key-input'),
      valueInput: () => cookieFormModal().getByTestId('cookie-value-input'),
      saveButton: () => cookieFormModal().getByTestId('cookie-form-modal-submit-btn')
    },
    deleteCookieDialog: {
      modal: deleteCookieModal,
      title: () => deleteCookieModal().getByTestId('delete-cookie-modal-title'),
      deleteButton: () => deleteCookieModal().getByTestId('delete-cookie-confirm-button')
    }
  };
};

export const openCookiesModal = async (page: Page) => {
  await test.step('Open Cookies modal from the status bar', async () => {
    const cookies = buildCookiesLocators(page);
    await cookies.statusBarTrigger().click();
    await cookies.modal().waitFor({ state: 'visible' });
  });
};

export const closeCookiesModal = async (page: Page) => {
  await test.step('Close Cookies modal', async () => {
    const cookies = buildCookiesLocators(page);
    await cookies.closeButton().click();
    await cookies.modal().waitFor({ state: 'hidden' });
  });
};

export const openAddCookieModal = async (page: Page) => {
  await test.step('Open the Add Cookie modal', async () => {
    const cookies = buildCookiesLocators(page);
    await cookies.addCookieButton().click();
    await cookies.cookieForm.modal().waitFor({ state: 'visible' });
  });
};

export const addCookie = async (page: Page, cookie: CookieInput) => {
  await test.step('Add cookie', async () => {
    const form = buildCookiesLocators(page).cookieForm;
    await form.domainInput().fill(cookie.domain);
    await form.keyInput().fill(cookie.key);
    await form.valueInput().fill(cookie.value);
    await form.saveButton().click();
    await form.modal().waitFor({ state: 'hidden' });
  });
};

export const openEditCookieModal = async (page: Page, domain: string, key: string) => {
  await test.step('Open the Modify Cookie modal from the edit icon', async () => {
    const cookies = buildCookiesLocators(page);
    await cookies.editCookieButton(domain, key).click();
    await cookies.cookieForm.modal().waitFor({ state: 'visible' });
  });
};

export const updateCookieValue = async (page: Page, value: string) => {
  await test.step('Update cookie value', async () => {
    const form = buildCookiesLocators(page).cookieForm;
    await form.valueInput().fill(value);
    await form.saveButton().click();
    await form.modal().waitFor({ state: 'hidden' });
  });
};

export const openDeleteCookieModal = async (page: Page, domain: string, key: string) => {
  await test.step('Open the Delete Cookie modal from the row delete icon', async () => {
    const cookies = buildCookiesLocators(page);
    await cookies.deleteCookieButton(domain, key).click();
    await cookies.deleteCookieDialog.modal().waitFor({ state: 'visible' });
  });
};

export const confirmDeleteCookie = async (page: Page) => {
  await test.step('Confirm cookie deletion', async () => {
    const dialog = buildCookiesLocators(page).deleteCookieDialog;
    await dialog.deleteButton().click();
    await dialog.modal().waitFor({ state: 'hidden' });
  });
};
