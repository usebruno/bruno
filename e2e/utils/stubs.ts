import path from 'path';
import { setTimeout } from 'timers/promises';
import { ElectronApplication } from '../playwright';

const COLLECTED_EVALUATE_PROMISE = 'Resulting promise was garbage collected';

// Electron 43's inspector keeps a weak handle on the promise behind electronApp.evaluate.
// When the main process is busy, GC collects it and Playwright reports
// "Resulting promise was garbage collected". Windows CI hits this while stubbing the
// file dialog. Reassigning showOpenDialog is idempotent, so the call is retried.
const isCollectedEvaluatePromise = (error: unknown) =>
  String(error instanceof Error ? error.message : error).includes(COLLECTED_EVALUATE_PROMISE);

const evaluateWithCollectedPromiseRetry = async (run: () => Promise<void>) => {
  const attempts = 5;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await run();
      return;
    } catch (error) {
      if (!isCollectedEvaluatePromise(error) || attempt === attempts - 1) throw error;
      await setTimeout(50);
    }
  }
};

/**
 * Stub the native directory picker so the next `showOpenDialog` resolves to `filePaths`.
 * Pass an empty array to simulate the user cancelling the dialog.
 */
export const stubOpenDirectoryDialog = async (app: ElectronApplication, filePaths: string[] = []) => {
  await evaluateWithCollectedPromiseRetry(() =>
    app.evaluate(({ dialog }, paths: string[]) => {
      (dialog as { showOpenDialog: typeof dialog.showOpenDialog }).showOpenDialog = () =>
        Promise.resolve({ canceled: paths.length === 0, filePaths: paths });
    }, filePaths)
  );
};

type DocumentsPathState = typeof globalThis & { __e2eOriginalDocumentsPath?: string };

export const stubDocumentsPath = async (app: ElectronApplication, documentsPath: string) => {
  await app.evaluate(({ app: electronApp }, dir: string) => {
    const state = globalThis as DocumentsPathState;
    if (state.__e2eOriginalDocumentsPath === undefined) {
      state.__e2eOriginalDocumentsPath = electronApp.getPath('documents');
    }
    electronApp.setPath('documents', dir);
  }, documentsPath);
};

export const restoreDocumentsPath = async (app: ElectronApplication) => {
  await app.evaluate(({ app: electronApp }) => {
    const state = globalThis as DocumentsPathState;
    if (state.__e2eOriginalDocumentsPath !== undefined) {
      electronApp.setPath('documents', state.__e2eOriginalDocumentsPath);
      delete state.__e2eOriginalDocumentsPath;
    }
  });
};

const MOUNT_SERVICE_PATH = path.resolve(__dirname, '../../packages/bruno-electron/src/services/mount');

type MountStubState = typeof globalThis & {
  __e2eMountGate?: { promise: Promise<void>; release: () => void };
  __e2eMountFailure?: string | null;
  __e2eMountStubInstalled?: boolean;
};

type MountStubUpdate = { hold?: boolean; failWith?: string | null };

const updateMountStub = async (app: ElectronApplication, update: MountStubUpdate) => {
  await app.evaluate((_electron, { mountServicePath, hold, failWith }) => {
    const state = globalThis as MountStubState;
    if (!state.__e2eMountStubInstalled) {
      const { MountManager } = (process as unknown as { mainModule: NodeModule }).mainModule.require(mountServicePath);
      const originalMount = MountManager.prototype.mount;
      MountManager.prototype.mount = async function (...args: unknown[]) {
        await state.__e2eMountGate?.promise;
        if (state.__e2eMountFailure) throw new Error(state.__e2eMountFailure);
        return originalMount.apply(this, args);
      };
      state.__e2eMountStubInstalled = true;
    }
    if (hold === true) {
      let release = () => {};
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      state.__e2eMountGate = { promise, release };
    }
    if (hold === false) {
      const gate = state.__e2eMountGate;
      delete state.__e2eMountGate;
      gate?.release();
    }
    if (failWith !== undefined) state.__e2eMountFailure = failWith;
  }, { mountServicePath: MOUNT_SERVICE_PATH, ...update });
};

export const holdCollectionMounts = (app: ElectronApplication) => updateMountStub(app, { hold: true });

export const releaseCollectionMounts = (app: ElectronApplication) => updateMountStub(app, { hold: false });

export const failCollectionMounts = (app: ElectronApplication) => updateMountStub(app, { failWith: 'Mount failed' });

export const restoreCollectionMounts = (app: ElectronApplication) => updateMountStub(app, { failWith: null });

type ShowInFolderState = typeof globalThis & { __e2eShownInFolder?: string[] };

export const stubShowItemInFolder = async (app: ElectronApplication) => {
  await app.evaluate(({ shell }) => {
    const state = globalThis as ShowInFolderState;
    state.__e2eShownInFolder = [];
    shell.showItemInFolder = (fullPath: string) => {
      state.__e2eShownInFolder?.push(fullPath);
    };
  });
};

export const shownInFolderPaths = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as ShowInFolderState).__e2eShownInFolder || []);
