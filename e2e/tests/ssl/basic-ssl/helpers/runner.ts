import { expect, type Page } from '../../../../playwright';
import { validateRunnerResults } from '../../../../pages';
import { certificateErrors, startTlsFixture } from '../fixture';

type TlsFixture = Awaited<ReturnType<typeof startTlsFixture>>;

const runnerCertificateErrors = {
  ...certificateErrors,
  // Electron can report a self-signed leaf as an unverified chain.
  selfSigned: /self.signed certificate|unable to verify (?:the )?first certificate/i
};

const tlsResult = (page: Page, name: string) =>
  page.getByTestId('runner-result-item').filter({
    has: page.getByText(name, { exact: true })
  });

export async function assertVerifiedTlsResults(page: Page, fixture: TlsFixture, hitsBefore: Record<string, number>) {
  const rejected = Object.entries(runnerCertificateErrors);
  await validateRunnerResults(page, {
    totalRequests: Object.keys(fixture.endpoints).length,
    passed: 2,
    failed: rejected.length,
    skipped: 0
  });

  for (const [name, error] of rejected) {
    await expect(tlsResult(page, name).getByTestId('runner-iteration-status-label'))
      .toHaveText(error);
    expect(fixture.hits[name], `${name} reached the HTTP handler`).toBe(hitsBefore[name]);
  }

  for (const name of ['trusted', 'completeChain']) {
    await expect(tlsResult(page, name).getByTestId('runner-result-status')).toContainText('200');
    expect(fixture.hits[name]).toBeGreaterThan(hitsBefore[name]);
  }
}

export async function assertUnverifiedTlsResults(page: Page, fixture: TlsFixture) {
  const names = Object.keys(fixture.endpoints);
  await validateRunnerResults(page, {
    totalRequests: names.length,
    passed: names.length,
    failed: 0,
    skipped: 0
  });

  for (const name of names) {
    await expect(tlsResult(page, name).getByTestId('runner-result-status')).toContainText('200');
  }
}
