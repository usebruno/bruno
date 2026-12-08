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
