import path from 'path';
import { test, expect, closeElectronApp } from '../../../playwright';
import { waitForReadyPage } from '../../../utils';
import { buildGitPageLocators, openGitPage } from '../../../pages/open-collection-modal/git-page';

const initUserDataPath = path.join(__dirname, 'init-user-data');
const SSH_WITHOUT_KEY = `sh -c 'echo "git@github.com: Permission denied (publickey)." >&2; exit 255'`;
const UNREACHABLE_REPOSITORY_URL = 'http://127.0.0.1:9/missing.git';
const toPosix = (value: string) => value.split(path.sep).join('/');

test.describe('Git page SSH access hint', () => {
  test('an SSH link without SSH set up points to the HTTPS link', async ({ launchElectronApp, createTmpDir }) => {
    const cloneTarget = toPosix(await createTmpDir('git-page-clone'));
    const app = await launchElectronApp({ initUserDataPath, templateVars: { cloneTarget }, dotEnv: { GIT_SSH_COMMAND: SSH_WITHOUT_KEY } });

    try {
      const page = await waitForReadyPage(app);
      const gitPage = buildGitPageLocators(page);
      await openGitPage(page);

      await test.step('Enter an SSH link', async () => {
        await gitPage.urlInput().fill('git@github.com:acme/api.git');
      });

      await test.step('The hint points to the HTTPS link', async () => {
        await expect(gitPage.sshAccessHint()).toHaveText(
          'This SSH link needs SSH access set up on this computer, so branches can\'t be listed and the clone will fail. Use the HTTPS link instead: https://github.com/acme/api.git'
        );
        await expect(gitPage.branchSelect()).toContainText('Repository default');
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test('a link that fails for other reasons keeps the default-branch hint', async ({ launchElectronApp, createTmpDir }) => {
    const cloneTarget = toPosix(await createTmpDir('git-page-clone'));
    const app = await launchElectronApp({ initUserDataPath, templateVars: { cloneTarget } });

    try {
      const page = await waitForReadyPage(app);
      const gitPage = buildGitPageLocators(page);
      await openGitPage(page);

      await test.step('Enter a link that cannot be reached', async () => {
        await gitPage.urlInput().fill(UNREACHABLE_REPOSITORY_URL);
      });

      await test.step('The default-branch hint shows, not the SSH hint', async () => {
        await expect(gitPage.branchesNotListedHint()).toBeVisible();
        await expect(gitPage.sshAccessHint()).toHaveCount(0);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
