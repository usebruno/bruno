/**
 * Entry point for the load-test utility process.
 *
 * Electron starts this with `utilityProcess.fork`; messages arrive on
 * `process.parentPort`. Under plain Node (`child_process.fork`) it falls back
 * to `process.send`, which is how the headless checks drive it.
 */
// Before anything loads @usebruno/js: Safe Mode scripts load only the libraries they use.
const quickJsSandbox = require('../engine/quickjs/install');

quickJsSandbox.installLazyQuickJs();
const { createCoordinator } = require('./coordinator');
const { estimateCapacity } = require('./estimate');
const { lowerProcessPriority, measureBusyCores } = require('./cpu-limit');

// Before any worker starts, so every worker thread inherits it.
lowerProcessPriority();

const parentPort = process.parentPort;
const send = (message) => (parentPort ? parentPort.postMessage(message) : process.send(message));
const onMessage = (handler) => (parentPort
  ? parentPort.on('message', (event) => handler(event.data))
  : process.on('message', handler));

let coordinator = null;
let starting = false;
let stopRequested = false;

// Measures how busy the machine already is (Auto uses fewer workers then), then starts the run.
const startRun = async (spec) => {
  starting = true;
  try {
    const busyCoresAtStart = await measureBusyCores(500);
    coordinator = createCoordinator({ spec: { ...spec, busyCoresAtStart }, send: (payload) => {
      send(payload);
      if (payload.type === 'complete') setTimeout(() => process.exit(0), 100);
    } });
    coordinator.start();
    if (stopRequested) coordinator.stop();
  } catch (error) {
    send({ type: 'failed', message: error.message });
    setTimeout(() => process.exit(1), 100);
  }
};

onMessage((message) => {
  if (message?.spec) quickJsSandbox.setSandboxStrategy(message.spec.sharedSandbox ? 'shared' : 'lazy');
  if (message?.type === 'start' && !coordinator && !starting) {
    startRun(message.spec);
  } else if (message?.type === 'estimate') {
    estimateCapacity({ spec: message.spec })
      .then((result) => send({ type: 'estimate-complete', result }))
      .catch((error) => send({ type: 'estimate-failed', message: error.message }))
      .finally(() => setTimeout(() => process.exit(0), 100));
  } else if (message?.type === 'stop') {
    stopRequested = true;
    coordinator?.stop();
  }
});
