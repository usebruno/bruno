import path from 'path';
import fs from 'fs';
import yaml from 'js-yaml';
import { test, expect, closeElectronApp } from '../../../playwright';
import { switchWorkspace, buildCommonLocators, openCloneDialogFromGitRemoteRow } from '../../../pages';
import { waitForReadyPage } from '../../../utils';
import { startLocalServer } from '../../../servers';
import { hasGitInstalled } from './helpers';

const initUserDataPath = path.join(__dirname, 'init-user-data');
const fixturesPath = path.join(__dirname, 'fixtures');

const WORKSPACE_NAME = 'Clone WS';
const SSH_KEY_NAMES = ['id_ed25519', 'work_key'];
const UNREACHABLE_SSH_URL = 'ssh://git@127.0.0.1:1/org/repo.git';
const REPOSITORY_COLLECTION_NAME = 'org-repo';

const createWorkspace = async (createTmpDir: (tag?: string) => Promise<string>, tag: string, remote: string): Promise<string> => {
  const workspacePath = await createTmpDir(tag);
  await fs.promises.cp(path.join(fixturesPath, 'clone-workspace'), workspacePath, { recursive: true });
  await fs.promises.mkdir(path.join(workspacePath, 'collections'), { recursive: true });
  const workspaceYmlPath = path.join(workspacePath, 'workspace.yml');
  const workspaceConfig = yaml.load(await fs.promises.readFile(workspaceYmlPath, 'utf8')) as { collections: object[] };
  workspaceConfig.collections.push({ name: REPOSITORY_COLLECTION_NAME, path: `collections/${REPOSITORY_COLLECTION_NAME}`, remote });
  await fs.promises.writeFile(workspaceYmlPath, yaml.dump(workspaceConfig));
  return workspacePath;
};

const createHomeWithSshKeys = async (createTmpDir: (tag?: string) => Promise<string>, keyNames: string[]): Promise<string> => {
  const homePath = await createTmpDir('ssh-home');
  const sshPath = path.join(homePath, '.ssh');
  await fs.promises.mkdir(sshPath);
  for (const keyName of keyNames) {
    await fs.promises.writeFile(path.join(sshPath, keyName), 'not a real key');
    await fs.promises.writeFile(path.join(sshPath, `${keyName}.pub`), 'not a real key');
  }
  return homePath;
};

// Makes the HTTPS clone fail on missing credentials, the error that brings up the SSH fallback
const gitWithoutCredentials = (homePath: string) => ({
  HOME: homePath,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
  GIT_ASKPASS: '',
  SSH_ASKPASS: ''
});

test.describe('Clone Git Repository SSH fallback', () => {
  test.skip(!hasGitInstalled(), 'requires git installed');
  test.skip(process.platform === 'win32', 'Git Credential Manager prompts for HTTPS credentials on Windows');

  let localServer: Awaited<ReturnType<typeof startLocalServer>>;
  let repositoryUrl: string;

  test.beforeAll(async () => {
    localServer = await startLocalServer((_req, res) => {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' });
      res.end();
    });
    repositoryUrl = `${localServer.url}/org/repo.git`;
  });

  test.afterAll(() => localServer.close());

  test('offers an SSH clone with the found keys when HTTPS has no credentials', async ({ launchElectronApp, createTmpDir }) => {
    const workspacePath = await createWorkspace(createTmpDir, 'clone-ssh-fallback', repositoryUrl);
    const homePath = await createHomeWithSshKeys(createTmpDir, SSH_KEY_NAMES);

    const app = await launchElectronApp({ initUserDataPath, templateVars: { workspacePath }, dotEnv: gitWithoutCredentials(homePath) });
    try {
      const page = await waitForReadyPage(app);
      const { cloneGitRepository } = buildCommonLocators(page);
      const { sshFallback } = cloneGitRepository;
      await switchWorkspace(page, WORKSPACE_NAME);

      await test.step('Clone an HTTPS repository that needs a login', async () => {
        await openCloneDialogFromGitRemoteRow(page, REPOSITORY_COLLECTION_NAME);
        await expect(cloneGitRepository.modal()).toContainText(repositoryUrl);
        await cloneGitRepository.button('Clone').click();
      });

      await test.step('The dialog offers SSH and names the git failure', async () => {
        await expect(sshFallback.title()).toHaveText('Use your SSH credentials instead?');
        await expect(sshFallback.panel()).toContainText('terminal prompts disabled');
      });

      await test.step('The first key is preselected and the URL is rewritten to SSH', async () => {
        await expect(sshFallback.keySelect()).toContainText(SSH_KEY_NAMES[0]);
        await expect(sshFallback.panel()).toContainText(`${SSH_KEY_NAMES.length} keys found in ~/.ssh`);
        await expect(sshFallback.urlInput()).toHaveValue('git@127.0.0.1:org/repo.git');
      });

      await test.step('Show details reveals the raw git error', async () => {
        await expect(sshFallback.details()).toBeHidden();
        await sshFallback.detailsToggle().click();
        await expect(sshFallback.details()).toContainText('could not read Username');
        await expect(sshFallback.detailsToggle()).toHaveText('Hide details');
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test('returns to the SSH options when the SSH clone fails and Back is clicked', async ({ launchElectronApp, createTmpDir }) => {
    const workspacePath = await createWorkspace(createTmpDir, 'clone-ssh-fallback-back', repositoryUrl);
    const homePath = await createHomeWithSshKeys(createTmpDir, SSH_KEY_NAMES);

    const app = await launchElectronApp({ initUserDataPath, templateVars: { workspacePath }, dotEnv: gitWithoutCredentials(homePath) });
    try {
      const page = await waitForReadyPage(app);
      const { cloneGitRepository } = buildCommonLocators(page);
      const { sshFallback, errorModal } = cloneGitRepository;
      await switchWorkspace(page, WORKSPACE_NAME);

      await test.step('Reach the SSH options from a failed HTTPS clone', async () => {
        await openCloneDialogFromGitRemoteRow(page, REPOSITORY_COLLECTION_NAME);
        await expect(cloneGitRepository.modal()).toContainText(repositoryUrl);
        await cloneGitRepository.button('Clone').click();
        await expect(sshFallback.panel()).toBeVisible();
      });

      await test.step('An SSH clone that cannot connect shows the git error', async () => {
        await sshFallback.urlInput().fill(UNREACHABLE_SSH_URL);
        await cloneGitRepository.button('Clone').click();
        await expect(errorModal.modal()).toBeVisible();
        await errorModal.closeButton().click();
        await expect(errorModal.modal()).toBeHidden();
      });

      await test.step('Back keeps the SSH options so another key or URL can be tried', async () => {
        await cloneGitRepository.backButton().click();
        await expect(sshFallback.panel()).toBeVisible();
        await expect(sshFallback.urlInput()).toHaveValue(UNREACHABLE_SSH_URL);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test('shows the git error without SSH options when no SSH keys are found', async ({ launchElectronApp, createTmpDir }) => {
    const workspacePath = await createWorkspace(createTmpDir, 'clone-ssh-fallback-no-keys', repositoryUrl);
    const homePath = await createHomeWithSshKeys(createTmpDir, []);

    const app = await launchElectronApp({ initUserDataPath, templateVars: { workspacePath }, dotEnv: gitWithoutCredentials(homePath) });
    try {
      const page = await waitForReadyPage(app);
      const { cloneGitRepository } = buildCommonLocators(page);
      const { sshFallback, errorModal } = cloneGitRepository;
      await switchWorkspace(page, WORKSPACE_NAME);

      await test.step('Clone an HTTPS repository that needs a login', async () => {
        await openCloneDialogFromGitRemoteRow(page, REPOSITORY_COLLECTION_NAME);
        await expect(cloneGitRepository.modal()).toContainText(repositoryUrl);
        await cloneGitRepository.button('Clone').click();
      });

      await test.step('The usual error popup shows and the SSH options do not', async () => {
        await expect(errorModal.modal()).toContainText('could not read Username');
        await expect(sshFallback.panel()).toBeHidden();
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
