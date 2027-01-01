import reducer, {
  showOpenCollectionModal,
  showOpenCollectionPage,
  importLoadStarted,
  importLoadEnded,
  importRequested,
  importRequestTaken,
  hideOpenCollectionModal,
  homePathLoaded,
  folderPickStarted,
  folderSearchStarted,
  folderSearchFinished,
  folderPickEnded,
  folderNoteDismissed,
  folderResultAddedToSearch,
  folderResultCleared,
  collectionsOpeningStarted,
  collectionsOpeningEnded,
  pageBusyChanged,
  recentsLoadStarted,
  recentsLoadFinished,
  recentsLoadFailed,
  myComputerScanStarted,
  myComputerLocationsReceived,
  myComputerStoredCollectionsLoaded,
  myComputerCollectionsFound,
  myComputerScanFinished,
  myComputerScanFailed,
  myComputerCollectionsGone
} from 'providers/ReduxStore/slices/open-collection-modal';
import { DEFAULT_OPEN_COLLECTION_PAGE, OPEN_COLLECTION_PAGE, OPEN_COLLECTION_SUB_PAGE } from 'utils/common/constants';
import { normalizePath } from 'utils/common/path';

jest.mock('utils/common/path', () => {
  const actual = jest.requireActual('utils/common/path');
  return { __esModule: true, ...actual, normalizePath: jest.fn(actual.normalizePath) };
});

const initialState = reducer(undefined, { type: 'init' });

const listResult = {
  id: 'search-1',
  type: 'list',
  collections: [{ path: '/work/api', name: 'API' }],
  preselect: [],
  note: { tone: 'info', text: 'Found 1 collection.' }
};

const applyActions = (actions) => actions.reduce(reducer, initialState);

describe('openCollectionModal slice', () => {
  it('starts closed with no page and nothing in progress, ready to open on the default page', () => {
    expect(initialState).toEqual({
      isOpen: false,
      page: null,
      lastPage: DEFAULT_OPEN_COLLECTION_PAGE,
      openingId: null,
      importLoadId: null,
      pageBusy: false,
      importRequest: null,
      homePath: null,
      chooseFolder: { status: 'idle', searchId: null, searchLabel: null, result: null },
      recents: { status: 'idle', loadId: null, items: [], error: null },
      myComputer: { status: 'idle', scanId: null, locations: null, collections: [], previousCollections: [], error: null }
    });
  });

  it('showOpenCollectionModal opens the modal on the given page', () => {
    expect(reducer(initialState, showOpenCollectionModal(OPEN_COLLECTION_PAGE.IMPORT))).toMatchObject({ isOpen: true, page: OPEN_COLLECTION_PAGE.IMPORT });
  });

  it('showOpenCollectionModal switches the page when the modal is already open', () => {
    const open = reducer(initialState, showOpenCollectionModal(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER));

    expect(reducer(open, showOpenCollectionModal(OPEN_COLLECTION_PAGE.RECENTS))).toMatchObject({ isOpen: true, page: OPEN_COLLECTION_PAGE.RECENTS });
  });

  it('showOpenCollectionPage changes the page', () => {
    const open = reducer(initialState, showOpenCollectionModal(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER));

    expect(reducer(open, showOpenCollectionPage(OPEN_COLLECTION_PAGE.MY_COMPUTER))).toEqual({
      ...open,
      page: OPEN_COLLECTION_PAGE.MY_COMPUTER,
      lastPage: OPEN_COLLECTION_PAGE.MY_COMPUTER
    });
  });

  it.each(Object.values(OPEN_COLLECTION_PAGE))('remembers the menu page %s and keeps it when the modal closes', (page) => {
    const closed = applyActions([showOpenCollectionModal(page), hideOpenCollectionModal()]);

    expect(closed).toEqual({ ...initialState, lastPage: page });
  });

  it('keeps the menu page a sub page was opened from, never the sub page', () => {
    const closed = applyActions([
      showOpenCollectionModal(OPEN_COLLECTION_PAGE.MY_COMPUTER),
      showOpenCollectionPage(OPEN_COLLECTION_SUB_PAGE.LOCATIONS),
      hideOpenCollectionModal()
    ]);

    expect(closed.lastPage).toBe(OPEN_COLLECTION_PAGE.MY_COMPUTER);
  });

  it('showOpenCollectionPage drops the note and keeps the rest of the result', () => {
    const found = applyActions([
      showOpenCollectionModal(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER),
      folderSearchStarted({ searchId: 'search-1', searchLabel: 'work' }),
      folderSearchFinished({ searchId: 'search-1', result: listResult })
    ]);

    expect(reducer(found, showOpenCollectionPage(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER)).chooseFolder.result).toEqual({ ...listResult, note: null });
  });

  it('tracks a folder pick and search, then keeps the result', () => {
    const picking = applyActions([folderPickStarted()]);
    expect(picking.chooseFolder.status).toBe('picking');

    const searching = reducer(picking, folderSearchStarted({ searchId: 'search-1', searchLabel: 'work' }));
    expect(searching.chooseFolder).toEqual({ status: 'searching', searchId: 'search-1', searchLabel: 'work', result: null });

    const finished = reducer(searching, folderSearchFinished({ searchId: 'search-1', result: listResult }));
    expect(finished.chooseFolder).toEqual({ status: 'idle', searchId: null, searchLabel: null, result: listResult });
  });

  it('ignores the result of a search that is no longer the current one', () => {
    const searching = applyActions([folderSearchStarted({ searchId: 'search-2', searchLabel: 'work' })]);

    expect(reducer(searching, folderSearchFinished({ searchId: 'search-1', result: listResult }))).toBe(searching);
  });

  it('folderPickEnded stops the pick or search and keeps the last result', () => {
    const searchingAgain = applyActions([
      folderSearchStarted({ searchId: 'search-1', searchLabel: 'work' }),
      folderSearchFinished({ searchId: 'search-1', result: listResult }),
      folderSearchStarted({ searchId: 'search-2', searchLabel: 'docs' })
    ]);

    expect(reducer(searchingAgain, folderPickEnded()).chooseFolder).toEqual({
      status: 'idle',
      searchId: null,
      searchLabel: null,
      result: listResult
    });
  });

  it('folderNoteDismissed drops the note and keeps the rest of the result', () => {
    const found = applyActions([
      folderSearchStarted({ searchId: 'search-1', searchLabel: 'work' }),
      folderSearchFinished({ searchId: 'search-1', result: listResult })
    ]);

    expect(reducer(found, folderNoteDismissed()).chooseFolder.result).toEqual({ ...listResult, note: null });
    expect(reducer(initialState, folderNoteDismissed())).toEqual(initialState);
  });

  it.each([
    ['showOpenCollectionPage', () => showOpenCollectionPage(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER)],
    ['folderNoteDismissed', () => folderNoteDismissed()]
  ])('%s drops a found list without collections together with its note', (_name, action) => {
    const emptyWorkspace = {
      ...listResult,
      collections: [],
      note: { tone: 'info', text: 'team is a Bruno workspace, not a collection.', workspacePath: '/work/team' }
    };
    const found = applyActions([
      folderSearchStarted({ searchId: 'search-1', searchLabel: 'team' }),
      folderSearchFinished({ searchId: 'search-1', result: emptyWorkspace })
    ]);

    expect(reducer(found, action()).chooseFolder.result).toBeNull();
  });

  describe('folderResultAddedToSearch', () => {
    const found = [
      folderSearchStarted({ searchId: 'search-1', searchLabel: 'work' }),
      folderSearchFinished({ searchId: 'search-1', result: listResult })
    ];
    const addedText = 'Bruno now also searches work. Its collections show up in My computer tab too.';

    it('swaps the note of that result and marks its folders as added', () => {
      const added = applyActions([...found, folderResultAddedToSearch({ resultId: 'search-1', text: addedText })]);

      expect(added.chooseFolder.result).toEqual({ ...listResult, note: { tone: 'info', text: addedText }, addedToSearch: true });
    });

    it('leaves a newer result alone, and does nothing without a result', () => {
      const newer = applyActions(found);

      expect(reducer(newer, folderResultAddedToSearch({ resultId: 'search-0', text: addedText }))).toBe(newer);
      expect(reducer(initialState, folderResultAddedToSearch({ resultId: 'search-1', text: addedText }))).toBe(initialState);
    });

    it('keeps a note the user dismissed in the meantime dismissed', () => {
      const dismissed = applyActions([...found, folderNoteDismissed()]);

      expect(reducer(dismissed, folderResultAddedToSearch({ resultId: 'search-1', text: addedText }))).toBe(dismissed);
    });
  });

  it('folderResultCleared drops the result', () => {
    const found = applyActions([
      folderSearchStarted({ searchId: 'search-1', searchLabel: 'work' }),
      folderSearchFinished({ searchId: 'search-1', result: listResult })
    ]);

    expect(reducer(found, folderResultCleared()).chooseFolder.result).toBeNull();
  });

  it('tracks collections being opened by the id of that opening', () => {
    const opening = applyActions([collectionsOpeningStarted('opening-1')]);
    expect(opening.openingId).toBe('opening-1');

    expect(reducer(opening, collectionsOpeningEnded('opening-0'))).toBe(opening);
    expect(reducer(opening, collectionsOpeningEnded('opening-1')).openingId).toBeNull();
  });

  it('tracks a busy page until the modal closes', () => {
    const busy = applyActions([showOpenCollectionModal('git'), pageBusyChanged(true)]);
    expect(busy.pageBusy).toBe(true);

    expect(reducer(busy, pageBusyChanged(false)).pageBusy).toBe(false);
    expect(reducer(busy, hideOpenCollectionModal()).pageBusy).toBe(false);
  });

  describe('importLoadId', () => {
    const importLoadId = (actions) => applyActions([showOpenCollectionModal(OPEN_COLLECTION_PAGE.IMPORT), ...actions]).importLoadId;

    it('tracks the load that is running', () => {
      expect(importLoadId([importLoadStarted('load-1')])).toBe('load-1');
      expect(importLoadId([importLoadStarted('load-1'), importLoadEnded()])).toBeNull();
    });

    it('forgets the load when the page changes but not when the same page is shown again', () => {
      const loading = [importLoadStarted('load-1')];

      expect(importLoadId([...loading, showOpenCollectionPage(OPEN_COLLECTION_PAGE.IMPORT)])).toBe('load-1');
      expect(importLoadId([...loading, showOpenCollectionPage(OPEN_COLLECTION_PAGE.RECENTS)])).toBeNull();
    });
  });

  describe('importRequest', () => {
    const files = [{ path: '/work/exports/openapi.yaml', name: 'openapi.yaml', format: 'openapi' }];
    const importRequest = (actions) => applyActions([showOpenCollectionModal(OPEN_COLLECTION_PAGE.IMPORT), ...actions]).importRequest;

    it('holds the files to import until the request is taken', () => {
      expect(importRequest([importRequested({ files })])).toEqual({ files });
      expect(importRequest([importRequested({ files }), importRequestTaken()])).toBeNull();
    });

    it('drops the request when the modal closes', () => {
      expect(importRequest([importRequested({ files }), hideOpenCollectionModal()])).toBeNull();
    });
  });

  describe('recents', () => {
    const items = [{ path: '/work/api', name: 'API', openedAt: 1700000000000, removedAt: null }];
    const recents = (actions) => applyActions([showOpenCollectionModal(OPEN_COLLECTION_PAGE.RECENTS), ...actions]).recents;
    const loaded = [recentsLoadStarted('load-1'), recentsLoadFinished({ loadId: 'load-1', items })];
    const failed = [recentsLoadStarted('load-1'), recentsLoadFailed({ loadId: 'load-1', error: 'disk failure' })];

    it('shows the first load as loading, then keeps the collections it read', () => {
      expect(recents([recentsLoadStarted('load-1')])).toEqual({ status: 'loading', loadId: 'load-1', items: [], error: null });
      expect(recents(loaded)).toEqual({ status: 'ready', loadId: null, items, error: null });
    });

    it('keeps showing the last answer while it loads again', () => {
      expect(recents([...loaded, recentsLoadStarted('load-2')])).toEqual({ status: 'ready', loadId: 'load-2', items, error: null });
      expect(recents([...failed, recentsLoadStarted('load-2')])).toEqual({ status: 'error', loadId: 'load-2', items: [], error: 'disk failure' });
    });

    it('keeps why a load failed until a later load succeeds', () => {
      expect(recents(failed)).toEqual({ status: 'error', loadId: null, items: [], error: 'disk failure' });
      expect(recents([...failed, recentsLoadStarted('load-2'), recentsLoadFinished({ loadId: 'load-2', items })]))
        .toEqual({ status: 'ready', loadId: null, items, error: null });
    });

    it('ignores the answer of a load that is no longer the current one', () => {
      const reloading = applyActions([recentsLoadStarted('load-1'), recentsLoadStarted('load-2')]);

      expect(reducer(reloading, recentsLoadFinished({ loadId: 'load-1', items }))).toBe(reloading);
      expect(reducer(reloading, recentsLoadFailed({ loadId: 'load-1', error: 'disk failure' }))).toBe(reloading);
    });

    it('forgets the collections when the modal closes', () => {
      expect(reducer(applyActions(loaded), hideOpenCollectionModal()).recents).toEqual(initialState.recents);
    });
  });

  describe('myComputer', () => {
    const workLocation = { id: '/work', path: '/work', kind: 'user' };
    const shopLocation = { id: '/shop', path: '/shop', kind: 'default-location' };
    const withStatus = (status, found = 0) => (location) => ({ ...location, status, found });
    const doneLocations = [withStatus('done', 1)(workLocation), withStatus('done', 1)(shopLocation)];

    const api = { path: '/work/api', name: 'API', mtime: 1700000000000, locationId: '/work' };
    const orders = { path: '/shop/orders', name: 'Orders', mtime: 1700000001000, locationId: '/shop' };
    const notes = { path: '/elsewhere/notes', name: 'Notes', mtime: 1700000002000, locationId: 'recents' };

    const firstScan = [
      myComputerScanStarted('scan-1'),
      myComputerLocationsReceived({ scanId: 'scan-1', locations: [workLocation, shopLocation] }),
      myComputerCollectionsFound({ scanId: 'scan-1', collections: [api, orders, notes] }),
      myComputerScanFinished({ scanId: 'scan-1', locations: doneLocations, error: null })
    ];
    const secondScanStarted = [...firstScan, myComputerScanStarted('scan-2')];

    const scannedModal = (actions) => applyActions([showOpenCollectionModal(OPEN_COLLECTION_PAGE.MY_COMPUTER), ...actions]);
    const myComputer = (actions) => scannedModal(actions).myComputer;

    it('shows a first scan as scanning with no locations until the main process answers', () => {
      expect(myComputer([myComputerScanStarted('scan-1')])).toEqual({
        status: 'scanning',
        scanId: 'scan-1',
        locations: null,
        collections: [],
        previousCollections: [],
        error: null
      });
    });

    it('marks every location of the answer as scanning', () => {
      const answered = myComputer([
        myComputerScanStarted('scan-1'),
        myComputerLocationsReceived({ scanId: 'scan-1', locations: [workLocation, shopLocation] })
      ]);

      expect(answered.locations).toEqual([withStatus('scanning')(workLocation), withStatus('scanning')(shopLocation)]);
    });

    it('keeps the status the answer gives a location the scan never reads', () => {
      const share = { id: '\\\\server\\share', path: '\\\\server\\share', kind: 'user' };
      const answered = myComputer([
        myComputerScanStarted('scan-1'),
        myComputerLocationsReceived({ scanId: 'scan-1', locations: [workLocation, { ...share, status: 'idle' }] })
      ]);

      expect(answered.locations).toEqual([withStatus('scanning')(workLocation), withStatus('idle')(share)]);
    });

    it('keeps the rows and locations on screen when a new scan starts, and starts its own rows empty', () => {
      expect(myComputer(secondScanStarted)).toEqual({
        status: 'scanning',
        scanId: 'scan-2',
        locations: doneLocations,
        collections: [],
        previousCollections: [api, orders, notes],
        error: null
      });
    });

    it('moves the rows of a scan that was restarted midway over the rows on screen', () => {
      const renamedApi = { ...api, name: 'Public API' };
      const restartedMidway = myComputer([
        ...secondScanStarted,
        myComputerCollectionsFound({ scanId: 'scan-2', collections: [renamedApi] }),
        myComputerScanStarted('scan-3')
      ]);

      expect(restartedMidway).toMatchObject({ scanId: 'scan-3', collections: [], previousCollections: [renamedApi, orders, notes] });
    });

    it('drops the rows of a location the new answer no longer has, and keeps Recents rows', () => {
      const withoutShop = myComputer([
        ...secondScanStarted,
        myComputerLocationsReceived({ scanId: 'scan-2', locations: [workLocation] })
      ]);

      expect(withoutShop.previousCollections).toEqual([api, notes]);
      expect(withoutShop.locations).toEqual([withStatus('scanning')(workLocation)]);
    });

    it('ignores the answer of a replaced scan, and an answer that arrives after its scan is done', () => {
      const restarted = scannedModal(secondScanStarted);
      const finishedFirst = scannedModal([
        myComputerScanStarted('scan-1'),
        myComputerScanFinished({ scanId: 'scan-1', locations: doneLocations, error: null })
      ]);

      expect(reducer(restarted, myComputerLocationsReceived({ scanId: 'scan-1', locations: [workLocation] }))).toBe(restarted);
      expect(reducer(finishedFirst, myComputerLocationsReceived({ scanId: 'scan-1', locations: [workLocation] }))).toBe(finishedFirst);
    });

    it('adds found collections in the order they arrive and updates a row with the same path in place', () => {
      const recentApi = { ...api, name: 'api', locationId: 'recents' };
      const scanning = myComputer([
        myComputerScanStarted('scan-1'),
        myComputerCollectionsFound({ scanId: 'scan-1', collections: [recentApi, notes] }),
        myComputerCollectionsFound({ scanId: 'scan-1', collections: [orders, api] })
      ]);

      expect(scanning.collections).toEqual([api, notes, orders]);
    });

    it('works out path keys only for the rows a batch adds, and keeps the earlier rows as they are', () => {
      const [freshApi, freshOrders, freshNotes] = [api, orders, notes].map((row) => ({ ...row }));
      const scanning = scannedModal([myComputerScanStarted('scan-1'), myComputerCollectionsFound({ scanId: 'scan-1', collections: [freshApi, freshOrders] })]);
      normalizePath.mockClear();

      const next = reducer(scanning, myComputerCollectionsFound({ scanId: 'scan-1', collections: [freshNotes] }));

      expect(next.myComputer.collections).toEqual([freshApi, freshOrders, freshNotes]);
      expect(next.myComputer.collections[0]).toBe(scanning.myComputer.collections[0]);
      expect(normalizePath).toHaveBeenCalledTimes(1);
    });

    it('carries the rows over to a new scan without working out their path keys again', () => {
      const scanned = scannedModal(firstScan);
      normalizePath.mockClear();

      const restarted = reducer(scanned, myComputerScanStarted('scan-2'));

      expect(restarted.myComputer.previousCollections).toEqual([api, orders, notes]);
      expect(normalizePath).not.toHaveBeenCalled();
    });

    it('keeps the same empty list of earlier rows when a first scan finishes', () => {
      const scanning = scannedModal(firstScan.slice(0, -1));

      const finished = reducer(scanning, firstScan[firstScan.length - 1]);

      expect(finished.myComputer.status).toBe('done');
      expect(finished.myComputer.previousCollections).toBe(scanning.myComputer.previousCollections);
    });

    it('ignores collections from a scan that is no longer the current one', () => {
      const restarted = scannedModal(secondScanStarted);

      expect(reducer(restarted, myComputerCollectionsFound({ scanId: 'scan-1', collections: [api] }))).toBe(restarted);
      expect(reducer(initialState, myComputerCollectionsFound({ scanId: 'scan-1', collections: [api] }))).toBe(initialState);
    });

    it('shows the final locations and only the rows of this scan once it is done', () => {
      const finalLocations = [withStatus('done', 1)(workLocation), withStatus('denied')(shopLocation)];
      const done = myComputer([
        ...secondScanStarted,
        myComputerLocationsReceived({ scanId: 'scan-2', locations: [workLocation, shopLocation] }),
        myComputerCollectionsFound({ scanId: 'scan-2', collections: [api] }),
        myComputerScanFinished({ scanId: 'scan-2', locations: finalLocations, error: null })
      ]);

      expect(done).toEqual({
        status: 'done',
        scanId: 'scan-2',
        locations: finalLocations,
        collections: [api],
        previousCollections: [],
        error: null
      });
    });

    it('keeps the rows on screen and says why when the scan ends with an error', () => {
      const idleLocations = [withStatus('idle')(workLocation), withStatus('idle')(shopLocation)];
      const failed = myComputer([
        ...secondScanStarted,
        myComputerCollectionsFound({ scanId: 'scan-2', collections: [api] }),
        myComputerScanFinished({ scanId: 'scan-2', locations: idleLocations, error: 'The collection scan stopped unexpectedly.' })
      ]);

      expect(failed).toEqual({
        status: 'error',
        scanId: 'scan-2',
        locations: idleLocations,
        collections: [api],
        previousCollections: [api, orders, notes],
        error: 'The collection scan stopped unexpectedly.'
      });
    });

    it('ignores the end of a scan that is no longer the current one', () => {
      const restarted = scannedModal(secondScanStarted);

      expect(reducer(restarted, myComputerScanFinished({ scanId: 'scan-1', locations: doneLocations, error: null }))).toBe(restarted);
      expect(reducer(restarted, myComputerScanFailed({ scanId: 'scan-1', error: 'Could not start the scan' }))).toBe(restarted);
    });

    it('keeps what was on screen and says why when a scan cannot start', () => {
      const failedStart = myComputer([...secondScanStarted, myComputerScanFailed({ scanId: 'scan-2', error: 'Could not start the scan' })]);

      expect(failedStart).toEqual({
        status: 'error',
        scanId: 'scan-2',
        locations: doneLocations,
        collections: [],
        previousCollections: [api, orders, notes],
        error: 'Could not start the scan'
      });
    });

    it('clears the error when the next scan starts', () => {
      const retried = myComputer([
        myComputerScanStarted('scan-1'),
        myComputerScanFailed({ scanId: 'scan-1', error: 'Could not start the scan' }),
        myComputerScanStarted('scan-2')
      ]);

      expect(retried).toMatchObject({ status: 'scanning', scanId: 'scan-2', error: null });
    });

    it('forgets the scan when the modal closes', () => {
      expect(reducer(scannedModal(secondScanStarted), hideOpenCollectionModal()).myComputer).toEqual(initialState.myComputer);
    });

    it('removes a collection whose folder is gone from the found and the previous collections', () => {
      const rescanning = myComputer([
        ...secondScanStarted,
        myComputerCollectionsFound({ scanId: 'scan-2', collections: [api] }),
        myComputerCollectionsGone(['/work/api', '/shop/orders'])
      ]);
      const scanned = myComputer([...firstScan, myComputerCollectionsGone(['/elsewhere/notes'])]);

      expect(rescanning.collections).toEqual([]);
      expect(rescanning.previousCollections).toEqual([notes]);
      expect(scanned.collections).toEqual([api, orders]);
    });

    it('takes a gone collection off the count of the location that found it, once', () => {
      const rescanning = myComputer([
        ...secondScanStarted,
        myComputerCollectionsFound({ scanId: 'scan-2', collections: [api] }),
        myComputerCollectionsGone(['/work/api'])
      ]);

      expect(rescanning.locations).toEqual([withStatus('done', 0)(workLocation), withStatus('done', 1)(shopLocation)]);
    });

    it('keeps the lists as they are when none of the gone folders is listed', () => {
      const scanned = scannedModal(firstScan);

      expect(reducer(scanned, myComputerCollectionsGone(['/work/elsewhere'])).myComputer).toBe(scanned.myComputer);
    });

    describe('stored collections', () => {
      const asStored = ({ locationId, ...row }) => row;
      const storedRows = [api, orders, notes].map(asStored);
      const answered = [
        myComputerScanStarted('scan-1'),
        myComputerLocationsReceived({ scanId: 'scan-1', locations: [workLocation, shopLocation] })
      ];
      const stored = (scanId) => myComputerStoredCollectionsLoaded({ scanId, collections: storedRows });

      it('shows the stored collections while the first scan runs', () => {
        expect(myComputer([...answered, stored('scan-1')])).toEqual({
          status: 'scanning',
          scanId: 'scan-1',
          locations: [withStatus('scanning')(workLocation), withStatus('scanning')(shopLocation)],
          collections: [],
          previousCollections: storedRows,
          error: null
        });
      });

      it('shows only what the scan found once it is done', () => {
        const done = myComputer([
          ...answered,
          stored('scan-1'),
          myComputerCollectionsFound({ scanId: 'scan-1', collections: [api] }),
          myComputerScanFinished({ scanId: 'scan-1', locations: doneLocations, error: null })
        ]);

        expect(done).toMatchObject({ status: 'done', collections: [api], previousCollections: [] });
      });

      it('keeps the stored collections on screen when the scan ends with an error', () => {
        const failed = myComputer([
          ...answered,
          stored('scan-1'),
          myComputerScanFinished({ scanId: 'scan-1', locations: doneLocations, error: 'The collection scan stopped unexpectedly.' })
        ]);

        expect(failed).toMatchObject({ status: 'error', previousCollections: storedRows });
      });

      it('keeps the stored collections through a rescan that drops a place until that rescan is done, since they do not say which place found them', () => {
        const rescanning = myComputer([
          ...answered,
          stored('scan-1'),
          myComputerScanStarted('scan-2'),
          myComputerLocationsReceived({ scanId: 'scan-2', locations: [workLocation] })
        ]);

        expect(rescanning.previousCollections).toEqual(storedRows);
      });

      it('ignores stored collections of another scan, of a scan that is over, and of a closed modal', () => {
        const scanning = scannedModal(answered);
        const done = scannedModal(firstScan);
        const closed = reducer(scanning, hideOpenCollectionModal());

        expect(reducer(scanning, stored('scan-0'))).toBe(scanning);
        expect(reducer(done, stored('scan-1'))).toBe(done);
        expect(reducer(closed, stored('scan-1'))).toBe(closed);
      });
    });
  });

  it('hideOpenCollectionModal resets everything so the next open starts fresh', () => {
    const busy = applyActions([
      showOpenCollectionModal(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER),
      collectionsOpeningStarted('opening-1'),
      folderSearchStarted({ searchId: 'search-1', searchLabel: 'work' })
    ]);

    expect(reducer(busy, hideOpenCollectionModal())).toEqual(initialState);
  });

  it('keeps the home folder when the modal closes', () => {
    const closed = applyActions([
      showOpenCollectionModal(OPEN_COLLECTION_PAGE.RECENTS),
      homePathLoaded('/Users/me'),
      hideOpenCollectionModal()
    ]);

    expect(closed).toEqual({ ...initialState, lastPage: OPEN_COLLECTION_PAGE.RECENTS, homePath: '/Users/me' });
  });
});
