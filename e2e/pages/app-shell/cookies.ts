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
      modal().getByTestId('cookies-header-add-button').or(modal().getByTestId('cookies-empty-state-add-button')),
    emptyStateAddButton: () => modal().getByTestId('cookies-empty-state-add-button'),
    closeButton: () => modal().getByTestId('modal-close-button'),
    domain: (domain: string) => domainItem(domain).getByTestId('cookie-domain-name'),
    cookieRow,
    cookieValue: (domain: string, key: string) => cookieRow(domain, key).getByTestId('cookie-value'),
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
      title: () => deleteCookieModal().getByTestId('modal-title'),
      deleteButton: () => deleteCookieModal().getByTestId('delete-cookie-confirm-button')
    }
  };
};

export const addCookie = async (page: Page, cookie: CookieInput) => {
  await test.step(`Add cookie ${cookie.key} for ${cookie.domain}`, async () => {
    const cookies = buildCookiesLocators(page);
    const form = cookies.cookieForm;
    await cookies.addCookieButton().click();
    await form.modal().waitFor({ state: 'visible' });
    await form.domainInput().fill(cookie.domain);
    await form.keyInput().fill(cookie.key);
    await form.valueInput().fill(cookie.value);
    await form.saveButton().click();
    await form.modal().waitFor({ state: 'hidden' });
  });
};

export const editCookieValue = async (page: Page, domain: string, key: string, value: string) => {
  await test.step(`Edit the value of cookie ${key} for ${domain}`, async () => {
    const cookies = buildCookiesLocators(page);
    const form = cookies.cookieForm;
    await cookies.editCookieButton(domain, key).click();
    await form.modal().waitFor({ state: 'visible' });
    await form.valueInput().fill(value);
    await form.saveButton().click();
    await form.modal().waitFor({ state: 'hidden' });
  });
};
