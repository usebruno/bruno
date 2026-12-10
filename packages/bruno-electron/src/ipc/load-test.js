/**
 * Load-test IPC.
 *
 * The main process resolves everything the run needs (items, variables,
 * settings, OAuth2 tokens) into a serializable RunSpec, then runs the
 * coordinator in a utility process so load traffic never touches the app's
 * event loop. Progress arrives as once-per-second summaries.
 */
const { normalizeCpuLimit } = require('../load/cpu-limit');
const fs = require('node:fs/promises');
const path = require('node:path');
const { ipcMain, utilityProcess, dialog, BrowserWindow } = require('electron');
const { cloneDeep } = require('lodash');
const { createEngine } = require('../engine');
const { createExecutionContext } = require('../engine/context');
const { prepareRequest } = require('../engine/prepare-request');
const { findItemInCollection, getAllRequestsInFolderRecursively, sortFolder, getEnvVars } = require('../engine/collection-utils');
const { createMainSettingsProvider, createMainOAuth2Provider, snapshotSettings } = require('../engine-host/main-adapters');
const { getProcessEnvVars } = require('../store/process-env');
const { slimCollectionForRun } = require('../load/run-spec');
const { readDataFile, DATA_MODES } = require('../load/data-file');
const { normalizeGroups } = require('../load/groups');

const SUPPORTED_ITEM_TYPES = new Set(['http-request', 'graphql-request']);

const EXPORT_FILTERS = {
  json: { name: 'JSON', extensions: ['json'] },
  csv: { name: 'CSV', extensions: ['csv'] },
  md: { name: 'Markdown', extensions: ['md'] },
  html: { name: 'HTML', extensions: ['html'] },
  pdf: { name: 'PDF', extensions: ['pdf'] }
};

// Renders the HTML report in a hidden window and prints it to PDF.
const renderPdf = async (html) => {
  const window = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return await window.webContents.printToPDF({ printBackground: true, landscape: true, pageSize: 'A4' });
  } finally {
    window.destroy();
  }
};
const runs = new Map();

const resolveItems = (collection, folderUid, itemUids) => {
  const scope = folderUid ? findItemInCollection(collection, folderUid) : collection;
  if (!scope) throw new Error('Folder not found');
  const requests = getAllRequestsInFolderRecursively(sortFolder(cloneDeep(scope)))
    .filter((item) => SUPPORTED_ITEM_TYPES.has(item.type));
  // itemUids carries the run order chosen in the Load Test tab.
  const selected = itemUids?.length
    ? itemUids.map((uid) => requests.find((item) => item.uid === uid)).filter(Boolean)
    : requests;
  if (!selected.length) throw new Error('No HTTP or GraphQL requests to run in this scope.');
  return selected;
};

// Setup and teardown requests, in the order given; any request in the collection.
const resolveOptionalItems = (collection, itemUids) => {
  if (!itemUids?.length) return [];
  const requests = getAllRequestsInFolderRecursively(sortFolder(cloneDeep(collection)))
    .filter((item) => SUPPORTED_ITEM_TYPES.has(item.type));
  return itemUids.map((uid) => requests.find((item) => item.uid === uid)).filter(Boolean);
};

// Interactive OAuth2 (login window, system browser) can only happen here, so
// tokens are fetched once before the run and handed to the workers.
const prefetchOAuth2Tokens = async ({ items, collection, envVars, runtimeVariables, processEnvVars }) => {
  const settings = createMainSettingsProvider();
  const engine = createEngine({ settings, events: { emit: () => {} }, oauth2: createMainOAuth2Provider() });
  const context = createExecutionContext({ collection, envVars, runtimeVariables, processEnvVars });
  const tokens = {};
  for (const item of items) {
    const request = await prepareRequest(cloneDeep(item), context.collection);
    if (!request.oauth2) continue;
    const { cacheKey, credentials, url, credentialsId } = await engine.resolveOAuth2(context, request);
    tokens[cacheKey] = { credentials, url, credentialsId };
  }
  return tokens;
};

const buildRunSpec = async ({ collection: fullCollection, folderUid, itemUids, environment, runtimeVariables, config }) => {
  const collection = slimCollectionForRun(fullCollection);
  const items = resolveItems(collection, folderUid, itemUids);
  const envVars = getEnvVars(environment || {});
  const processEnvVars = getProcessEnvVars(collection.uid);
  const settings = await snapshotSettings(createMainSettingsProvider(), collection);
  const mode = config.mode === 'quick' ? 'quick' : 'scenario';
  // Quick mode prepares every selected request once per user and resends them in order.
  const runItems = items;
  const setupItems = resolveOptionalItems(collection, config.setupItemUids);
  const teardownItems = resolveOptionalItems(collection, config.teardownItemUids);
  const setupScope = config.setupScope === 'user' ? 'user' : 'test';
  // User groups: each with its own requests, order and setup/teardown.
  const groups = Array.isArray(config.groups) && config.groups.length > 1
    ? config.groups.map((group, index) => {
        const name = String(group.name || `Group ${index + 1}`).slice(0, 60);
        let groupItems;
        try {
          groupItems = resolveItems(collection, undefined, group.itemUids);
        } catch {
          throw new Error(`Group "${name}" has no requests selected.`);
        }
        return {
          id: String(group.id || `group-${index + 1}`),
          name,
          share: Math.max(0, Number(group.share) || 0),
          items: groupItems,
          setupItems: resolveOptionalItems(collection, group.setupItemUids),
          teardownItems: resolveOptionalItems(collection, group.teardownItemUids),
          setupScope: group.setupScope === 'user' ? 'user' : 'test'
        };
      })
    : null;
  // Iteration data is read fresh at start, so edits to the file since it was chosen are used.
  let data = null;
  if (config.dataFile?.path) {
    const parsed = await readDataFile(config.dataFile.path);
    data = { name: path.basename(config.dataFile.path), columns: parsed.columns, rows: parsed.rows, mode: DATA_MODES.has(config.dataMode) ? config.dataMode : 'user' };
  }
  const oauth2Tokens = await prefetchOAuth2Tokens({
    items: groups ? groups.flatMap((group) => [...group.setupItems, ...group.items, ...group.teardownItems]) : [...setupItems, ...runItems, ...teardownItems],
    collection,
    envVars,
    runtimeVariables,
    processEnvVars
  });

  return {
    mode,
    collection,
    items: runItems,
    setupItems,
    teardownItems,
    setupScope,
    groups,
    data,
    envVars,
    runtimeVariables: runtimeVariables || {},
    processEnvVars,
    settings,
    oauth2Tokens,
    cookies: { send: settings.sendCookies, store: settings.storeCookies },
    profile: config.profile,
    thinkTimeMs: config.thinkTimeMs || 0,
    cpuLimit: normalizeCpuLimit(config.cpuLimit),
    // Opt-in: reuse warm Safe Mode sandboxes between scripts (faster; state can leak between users).
    sharedSandbox: config.sharedSandbox === true,
    // Workers to use at most (null = one per spare core).
    maxWorkers: config.maxWorkers === 'max' ? 'max' : Number.isInteger(Number(config.maxWorkers)) && Number(config.maxWorkers) >= 1 ? Number(config.maxWorkers) : null,
    thinkTimeJitter: config.thinkTimeJitter ?? 0.2,
    requestDelayMs: config.requestDelayMs || 0,
    gracefulStopSec: config.gracefulStopSec ?? 10,
    thresholds: config.thresholds || []
  };
};

const registerLoadTestIpc = (mainWindow) => {
  const sendEvent = (runUid, payload) => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('main:load-test-event', { runUid, ...payload });
  };

  ipcMain.handle('renderer:load-test-start', async (event, { runUid, collection, folderUid, itemUids, environment, runtimeVariables, config }) => {
    if (!runUid || !collection || !config?.profile) {
      throw new Error('Invalid load test request');
    }
    if (runs.has(runUid)) {
      throw new Error('This load test is already running');
    }

    const spec = await buildRunSpec({ collection, folderUid, itemUids, environment, runtimeVariables, config });
    const child = utilityProcess.fork(path.join(__dirname, '../load/utility-entry.js'), [], { serviceName: 'Bruno Load Test' });
    runs.set(runUid, { child, completed: false });

    child.on('message', (message) => {
      const run = runs.get(runUid);
      if (message?.type === 'complete' || message?.type === 'failed') {
        if (run) run.completed = true;
      }
      sendEvent(runUid, message);
    });
    child.on('exit', (code) => {
      const run = runs.get(runUid);
      if (run && !run.completed) {
        sendEvent(runUid, { type: 'failed', message: `The load test process stopped unexpectedly (exit code ${code}).` });
      }
      runs.delete(runUid);
    });

    child.postMessage({ type: 'start', spec });
    return {
      items: normalizeGroups(spec).flatMap((group) => group.requests.map((entry) => entry.label)),
      groups: spec.groups ? spec.groups.map((group) => ({ name: group.name, share: group.share })) : null,
      setup: spec.setupItems.map((item) => item.name),
      teardown: spec.teardownItems.map((item) => item.name),
      setupScope: spec.setupScope,
      data: spec.data ? { name: spec.data.name, rows: spec.data.rows.length, mode: spec.data.mode } : null,
      mode: spec.mode
    };
  });

  // Measures what one virtual user costs on this machine for this collection.
  // Runs a few iterations per worker against the real server; returns raw
  // measurements, which the renderer turns into a user limit.
  ipcMain.handle('renderer:load-test-estimate', async (event, { collection, folderUid, itemUids, environment, runtimeVariables, config }) => {
    if (!collection || !config) {
      throw new Error('Invalid capacity estimate request');
    }
    const spec = await buildRunSpec({
      collection,
      folderUid,
      itemUids,
      environment,
      runtimeVariables,
      config: { ...config, profile: { type: 'fixed', vus: 1, durationSec: 1 } }
    });

    return new Promise((resolve, reject) => {
      const child = utilityProcess.fork(path.join(__dirname, '../load/utility-entry.js'), [], { serviceName: 'Bruno Load Test Estimate' });
      let settled = false;
      child.on('message', (message) => {
        if (message?.type === 'estimate-complete') {
          settled = true;
          resolve({ ...message.result, items: spec.items.map((item) => item.name), mode: spec.mode });
        } else if (message?.type === 'estimate-failed') {
          settled = true;
          reject(new Error(message.message));
        }
      });
      child.on('exit', (code) => {
        if (!settled) reject(new Error(`The capacity estimate stopped unexpectedly (exit code ${code}).`));
      });
      child.postMessage({ type: 'estimate', spec });
    });
  });

  ipcMain.handle('renderer:load-test-export', async (event, { extension, fileName, content }) => {
    const filter = EXPORT_FILTERS[extension];
    if (!filter || typeof content !== 'string' || typeof fileName !== 'string') {
      throw new Error('Invalid export request');
    }

    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: `${path.basename(fileName)}.${extension}`,
      filters: [filter]
    });
    if (canceled || !filePath) return { canceled: true };

    const data = extension === 'pdf' ? await renderPdf(content) : content;
    await fs.writeFile(filePath, data);
    return { filePath };
  });

  // Choose a CSV or JSON file of iteration data; returns a summary for the form.
  ipcMain.handle('renderer:load-test-pick-data-file', async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose iteration data',
      properties: ['openFile'],
      filters: [{ name: 'CSV or JSON', extensions: ['csv', 'json'] }]
    });
    if (canceled || !filePaths?.length) return { canceled: true };
    const filePath = filePaths[0];
    const { columns, rows } = await readDataFile(filePath);
    return { path: filePath, name: path.basename(filePath), columns, rowCount: rows.length, sample: rows.slice(0, 3) };
  });

  ipcMain.handle('renderer:load-test-stop', async (event, runUid) => {
    const run = runs.get(runUid);
    if (run) run.child.postMessage({ type: 'stop' });
  });
};

module.exports = { registerLoadTestIpc };
