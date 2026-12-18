const path = require('node:path');
const { filterCollectionsInSearch, isUncPath } = require('./locations');

const SCANNER_ENTRY = path.join(__dirname, 'scanner-process.js');
const STOPPED_UNEXPECTEDLY = 'The collection scan stopped unexpectedly.';

const markNeverScanned = (location) => (isUncPath(location.path, process.platform) ? { ...location, status: 'idle' } : location);

class CollectionScanner {
  #fork;
  #send;
  #saveCollections;
  #readStoredCollections;
  #readLocations;
  #readRecents;
  #readExcludedPaths;
  #readHomePath;
  #readKnownFolders;
  #running = null;

  constructor({ fork, send, saveCollections, readStoredCollections, readLocations, readRecents, readExcludedPaths, readHomePath, readKnownFolders }) {
    this.#fork = fork;
    this.#send = send;
    this.#saveCollections = saveCollections;
    this.#readStoredCollections = readStoredCollections;
    this.#readLocations = readLocations;
    this.#readRecents = readRecents;
    this.#readExcludedPaths = readExcludedPaths;
    this.#readHomePath = readHomePath;
    this.#readKnownFolders = readKnownFolders;
  }

  async start(scanId, { includeStoredCollections = false } = {}) {
    if (this.#running?.scanId === scanId) {
      throw new Error(`Collection scan ${scanId} is already running`);
    }
    this.stop();
    const scan = { scanId, locations: null, child: null, collectionBatches: [] };
    this.#running = scan;
    try {
      const locations = await this.#readLocations();
      const recents = this.#readRecents();
      const excludedPaths = this.#readExcludedPaths();
      const homePath = this.#readHomePath();
      const knownFolders = this.#readKnownFolders();
      if (this.#running !== scan) {
        return null;
      }
      scan.locations = locations;
      scan.child = this.#fork(SCANNER_ENTRY, [], {
        serviceName: 'Bruno collection scan',
        stdio: 'inherit',
        env: { ...process.env, UV_THREADPOOL_SIZE: '4' }
      });
      const finishUnexpectedly = () => {
        if (this.#running === scan) {
          this.#finish(scan, [], STOPPED_UNEXPECTEDLY);
        }
      };
      scan.child.on('message', (message) => this.#handleMessage(scan, message));
      scan.child.on('error', finishUnexpectedly);
      scan.child.on('exit', finishUnexpectedly);
      scan.child.postMessage({
        locations,
        recents,
        excludedPaths,
        homePath,
        knownFolders
      });
      const started = { locations: locations.map(markNeverScanned) };
      if (!includeStoredCollections) {
        return started;
      }
      return { ...started, storedCollections: filterCollectionsInSearch(this.#readStoredCollections(), locations) };
    } catch (error) {
      if (this.#running === scan) {
        this.#running = null;
      }
      throw error;
    }
  }

  cancel(scanId) {
    if (this.#running?.scanId === scanId) {
      this.stop();
    }
  }

  stop() {
    const child = this.#running?.child;
    this.#running = null;
    if (child && !child.kill()) {
      child.once('spawn', () => child.kill());
    }
  }

  #handleMessage(scan, message) {
    if (this.#running !== scan) {
      return;
    }
    if (message.type === 'batch') {
      scan.collectionBatches.push(message.collections);
      this.#send('main:collection-scan:batch', { scanId: scan.scanId, collections: message.collections });
    } else if (message.type === 'done') {
      this.#finish(scan, message.locations, null);
    } else if (message.type === 'error') {
      this.#finish(scan, [], message.message || STOPPED_UNEXPECTEDLY);
    }
  }

  #finish(scan, reportedLocations, error) {
    this.#running = null;
    const reported = new Map(reportedLocations.map((location) => [location.id, location]));
    this.#send('main:collection-scan:done', {
      scanId: scan.scanId,
      locations: scan.locations.map((location) => {
        const { status, found } = reported.get(location.id) || { status: 'idle', found: 0 };
        return { ...location, status, found };
      }),
      error
    });
    if (!error) {
      this.#saveCollections(scan.collectionBatches.flat());
    }
  }
}

module.exports = {
  CollectionScanner,
  SCANNER_ENTRY
};
