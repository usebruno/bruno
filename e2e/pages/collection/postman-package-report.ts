import { Page } from '../../playwright';

export const buildPostmanPackageReportLocators = (page: Page) => {
  const modal = () => page.getByTestId('postman-package-report-modal');
  const needsInstallSection = () => modal().getByTestId('postman-package-report-needs-install');
  const devModeSection = () => modal().getByTestId('postman-package-report-dev-mode');

  return {
    modal,
    title: () => modal().getByTestId('modal-title'),
    needsInstallSection,
    needsInstallPackages: () => needsInstallSection().getByRole('listitem'),
    installCommand: () => modal().getByTestId('postman-package-report-install-command'),
    devModeSection,
    devModePackages: () => devModeSection().getByRole('listitem'),
    switchToDeveloperModeButton: () => modal().getByTestId('switch-to-developer-mode'),
    skipButton: () => modal().getByRole('button', { name: 'Skip', exact: true }),
    confirmButton: () => modal().getByTestId('postman-package-report-modal-submit-btn')
  };
};

export const skipPackageInstall = async (page: Page) => {
  const report = buildPostmanPackageReportLocators(page);
  await report.skipButton().click();
  await report.modal().waitFor({ state: 'hidden' });
};

export const closePackageReport = async (page: Page) => {
  const report = buildPostmanPackageReportLocators(page);
  await report.confirmButton().click();
  await report.modal().waitFor({ state: 'hidden' });
};
