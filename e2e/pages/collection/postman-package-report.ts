import { Page } from '../../playwright';

export const buildPostmanPackageReportLocators = (page: Page) => {
  const modal = () => page.getByTestId('postman-package-report-modal');
  const needsInstallSection = () => modal().getByTestId('postman-package-report-needs-install');
  const devModeSection = () => modal().getByTestId('postman-package-report-dev-mode');
  const unsupportedSection = () => modal().getByTestId('postman-package-report-unsupported');

  return {
    modal,
    title: () => modal().getByTestId('modal-title'),
    needsInstallPackages: () => needsInstallSection().getByRole('listitem'),
    installCommand: () => modal().getByTestId('postman-package-report-install-command'),
    devModeSection,
    devModePackages: () => devModeSection().getByRole('listitem'),
    unsupportedSection,
    unsupportedPackages: () => unsupportedSection().getByRole('listitem'),
    switchToDeveloperModeButton: () => modal().getByTestId('switch-to-developer-mode'),
    skipButton: () => modal().getByRole('button', { name: 'Skip', exact: true }),
    confirmButton: () => modal().getByTestId('postman-package-report-modal-submit-btn')
  };
};

export const closePackageReport = async (page: Page, button: 'skip' | 'confirm') => {
  const report = buildPostmanPackageReportLocators(page);
  await (button === 'skip' ? report.skipButton() : report.confirmButton()).click();
  await report.modal().waitFor({ state: 'hidden' });
};
