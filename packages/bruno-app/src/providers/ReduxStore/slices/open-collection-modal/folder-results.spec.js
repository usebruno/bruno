import { getFolderSearchOutcome } from './folder-results';

const folder = (path, status, collectionPaths = [], importableFiles = []) => ({ path, status, collectionPaths, importableFiles });

const searchResult = ({ folders, collections = [], brokenCollectionPaths = [], unreadableFolderCount = 0, stoppedEarly = false }) => ({
  folders,
  collections,
  brokenCollectionPaths,
  unreadableFolderCount,
  stoppedEarly
});

const HINT = 'A collection folder has a bruno.json or opencollection.yml at its top level.';
const STOPPED_EARLY = 'Bruno stopped searching after too many folders, so some collections may be missing.';
const nothingOpen = new Set();

const api = { path: '/work/api', name: 'API' };
const billing = { path: '/work/billing', name: 'Billing' };
const orders = { path: '/shop/orders', name: 'Orders' };

describe('getFolderSearchOutcome with one folder', () => {
  it.each([
    ['not-found', 'api doesn’t exist anymore.'],
    ['no-access', 'Bruno can’t read api. Check its permissions.'],
    ['not-a-folder', 'api isn’t a folder.'],
    ['unreadable', 'Bruno couldn’t read api.'],
    ['broken-collection', 'Bruno can’t open api because its config can’t be read. Check its bruno.json or opencollection.yml.']
  ])('explains a %s folder', (status, text) => {
    const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/api', status)] }), nothingOpen);

    expect(outcome).toEqual({ type: 'message', note: { tone: 'warning', text } });
  });

  it('opens a collection that is not open yet', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder(api.path, 'collection', [api.path])], collections: [api] }),
      nothingOpen
    );

    expect(outcome).toEqual({ type: 'open', paths: [api.path], skippedText: '' });
  });

  it('switches to a collection that is already open', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder(api.path, 'collection', [api.path])], collections: [api] }),
      new Set([api.path])
    );

    expect(outcome).toEqual({ type: 'switch', path: api.path, name: 'API', skippedText: '' });
  });

  describe('a picked Bruno workspace', () => {
    const orders = { path: '/work/petstore/orders', name: 'Orders' };

    it('lists the collections inside it and offers to open it as a workspace', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({ folders: [folder('/work/petstore', 'workspace', [orders.path])], collections: [orders] }),
        nothingOpen
      );

      expect(outcome).toEqual({
        type: 'list',
        collections: [orders],
        folders: ['/work/petstore'],
        preselect: [],
        note: { tone: 'info', text: 'These collections are part of the petstore workspace.', workspacePath: '/work/petstore' }
      });
    });

    it('does not repeat "workspace" when the folder name already ends with it', () => {
      const folderPath = '/work/Petstore Workspace';
      const outcome = getFolderSearchOutcome(
        searchResult({ folders: [folder(folderPath, 'workspace', [orders.path])], collections: [orders] }),
        nothingOpen
      );

      expect(outcome.note.text).toBe('These collections are part of the Petstore Workspace.');
    });

    it('shows a workspace without collections as an empty list, says it is not a collection and offers to open it', () => {
      const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/petstore', 'workspace')] }), nothingOpen);

      expect(outcome).toEqual({
        type: 'list',
        collections: [],
        folders: ['/work/petstore'],
        preselect: [],
        note: { tone: 'info', text: 'petstore is a Bruno workspace, not a collection.', workspacePath: '/work/petstore' }
      });
    });

    it('warns about the collections inside it that cannot be opened and the folders inside it that cannot be read', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({
          folders: [folder('/work/petstore', 'workspace', [orders.path])],
          collections: [orders],
          brokenCollectionPaths: ['/work/petstore/billing'],
          unreadableFolderCount: 2
        }),
        nothingOpen
      );

      expect(outcome.note).toEqual({
        tone: 'warning',
        text: 'These collections are part of the petstore workspace. 1 collection was skipped because its config can’t be read. Bruno couldn’t read 2 folders inside it.',
        workspacePath: '/work/petstore'
      });
    });

    it('warns that collections may be missing when the search inside a workspace stopped early', () => {
      const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/petstore', 'workspace')], stoppedEarly: true }), nothingOpen);

      expect(outcome.note).toEqual({
        tone: 'warning',
        text: `petstore is a Bruno workspace, not a collection. ${STOPPED_EARLY}`,
        workspacePath: '/work/petstore'
      });
    });

    it('offers to open a workspace that is a collection too as a workspace, listing that collection', () => {
      const petstore = { path: '/work/petstore', name: 'Petstore' };
      const outcome = getFolderSearchOutcome(
        searchResult({ folders: [folder(petstore.path, 'workspace', [petstore.path])], collections: [petstore] }),
        nothingOpen
      );

      expect(outcome).toEqual({
        type: 'list',
        collections: [petstore],
        folders: [petstore.path],
        preselect: [],
        note: { tone: 'info', text: 'These collections are part of the petstore workspace.', workspacePath: petstore.path }
      });
    });

    it('says files dropped with a workspace were left out', () => {
      const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/petstore', 'workspace')] }), nothingOpen, 1);

      expect(outcome.note.text).toBe('petstore is a Bruno workspace, not a collection. 1 dropped file wasn’t opened. Use Import file or URL to import it.');
    });
  });

  it('lists the collections inside a plain folder', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [billing.path, api.path])], collections: [billing, api] }),
      nothingOpen
    );

    expect(outcome).toEqual({
      type: 'list',
      collections: [billing, api],
      folders: ['/work'],
      preselect: [],
      note: { tone: 'info', text: 'Show this folder in My computer tab every time?' }
    });
  });

  describe('a picked folder that My computer already searches', () => {
    const searchedFolder = (path, status, collectionPaths) => ({ ...folder(path, status, collectionPaths), isInSearchLocations: true });

    it('lists the collections inside it without asking to show the folder in My computer', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({ folders: [searchedFolder('/work', 'folder', [billing.path, api.path])], collections: [billing, api] }),
        nothingOpen
      );

      expect(outcome).toEqual({ type: 'list', collections: [billing, api], folders: [], preselect: [], note: null });
    });

    it('still warns about the collections and folders inside it that cannot be read', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({
          folders: [searchedFolder('/work', 'folder', [billing.path])],
          collections: [billing],
          brokenCollectionPaths: [api.path],
          unreadableFolderCount: 1
        }),
        nothingOpen
      );

      expect(outcome.folders).toEqual([]);
      expect(outcome.note).toEqual({
        tone: 'warning',
        text: '1 collection was skipped because its config can’t be read. Bruno couldn’t read 1 folder inside it.'
      });
    });

    it('says files dropped with it were left out', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({ folders: [searchedFolder('/work', 'folder', [api.path])], collections: [api] }),
        nothingOpen,
        1
      );

      expect(outcome.note).toEqual({ tone: 'info', text: '1 dropped file wasn’t opened. Use Import file or URL to import it.' });
    });

    it('still offers to open a picked workspace as a workspace', () => {
      const petstoreOrders = { path: '/work/petstore/orders', name: 'Orders' };
      const outcome = getFolderSearchOutcome(
        searchResult({ folders: [searchedFolder('/work/petstore', 'workspace', [petstoreOrders.path])], collections: [petstoreOrders] }),
        nothingOpen
      );

      expect(outcome.note).toEqual({
        tone: 'info',
        text: 'These collections are part of the petstore workspace.',
        workspacePath: '/work/petstore'
      });
    });
  });

  it('leaves the picking to the user even when one collection inside can be opened', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path, billing.path])], collections: [api, billing] }),
      new Set([api.path])
    );

    expect(outcome.preselect).toEqual([]);
  });

  it('says the same thing when every collection inside is already open', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path, billing.path])], collections: [api, billing] }),
      new Set([api.path, billing.path])
    );

    expect(outcome.note.text).toBe('Show this folder in My computer tab every time?');
  });

  it('explains a folder without collections', () => {
    const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/notes', 'folder')] }), nothingOpen);

    expect(outcome).toEqual({ type: 'message', note: { tone: 'danger', text: `notes isn’t a Bruno collection. ${HINT}` } });
  });

  it.each([
    ['postman', 'Orders.postman_collection.json'],
    ['insomnia', 'insomnia.json'],
    ['openapi', 'openapi.yaml']
  ])('imports a folder with a %s file straight away', (format, name) => {
    const file = { path: `/work/exports/${name}`, name, format };
    const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/exports', 'folder', [], [file])] }), nothingOpen);

    expect(outcome).toEqual({ type: 'import', files: [file], skippedText: '' });
  });

  it('imports every export file of a folder and says which ZIPs it left out', () => {
    const postman = { path: '/work/exports/orders.json', name: 'orders.json', format: 'postman' };
    const zip = { path: '/work/exports/backup.zip', name: 'backup.zip', format: 'zip' };
    const openApi = { path: '/work/exports/openapi.yaml', name: 'openapi.yaml', format: 'openapi' };
    const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/exports', 'folder', [], [postman, zip, openApi])] }), nothingOpen);

    expect(outcome).toEqual({ type: 'import', files: [postman, openApi], skippedText: 'backup.zip wasn’t imported. Use Import file or URL to import it.' });
  });

  it('names every ZIP it left out next to the folders inside that could not be read', () => {
    const openApi = { path: '/work/exports/openapi.yaml', name: 'openapi.yaml', format: 'openapi' };
    const zips = [{ path: '/work/exports/a.zip', name: 'a.zip', format: 'zip' }, { path: '/work/exports/b.zip', name: 'b.zip', format: 'zip' }];
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/exports', 'folder', [], [openApi, ...zips])], unreadableFolderCount: 1 }),
      nothingOpen
    );

    expect(outcome.skippedText).toBe('a.zip, b.zip weren’t imported. Use Import file or URL to import them. Bruno couldn’t read 1 folder inside exports.');
  });

  it('says which folders inside could not be read when it imports a folder', () => {
    const file = { path: '/work/exports/openapi.yaml', name: 'openapi.yaml', format: 'openapi' };
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/exports', 'folder', [], [file])], unreadableFolderCount: 1 }),
      nothingOpen
    );

    expect(outcome).toEqual({ type: 'import', files: [file], skippedText: 'Bruno couldn’t read 1 folder inside exports.' });
  });

  it('says files dropped with a folder it imports were left out', () => {
    const file = { path: '/work/exports/openapi.yaml', name: 'openapi.yaml', format: 'openapi' };
    const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/exports', 'folder', [], [file])] }), nothingOpen, 1);

    expect(outcome.skippedText).toBe('1 dropped file wasn’t opened. Use Import file or URL to import it.');
  });

  it('says a folder with only a ZIP needs importing', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/exports', 'folder', [], [{ path: '/work/exports/backup.zip', name: 'backup.zip', format: 'zip' }])] }),
      nothingOpen
    );

    expect(outcome).toEqual({
      type: 'message',
      note: {
        tone: 'info',
        text: 'exports isn’t a collection, but it has an importable file in it (backup.zip). That needs importing, not opening.',
        importFile: { path: '/work/exports/backup.zip', name: 'backup.zip', format: 'zip' }
      }
    });
  });

  it('names the first ZIP and warns when folders inside could not be read', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder('/work/exports', 'folder', [], [
          { name: 'a.zip', format: 'zip' },
          { name: 'b.zip', format: 'zip' }
        ])],
        unreadableFolderCount: 1
      }),
      nothingOpen
    );

    expect(outcome.note).toEqual({
      tone: 'warning',
      text: 'exports isn’t a collection, but it has an importable file in it (a.zip). That needs importing, not opening. Bruno couldn’t read 1 folder inside it.',
      importFile: { name: 'a.zip', format: 'zip' }
    });
  });

  it('says how many folders inside could not be read when nothing was found', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder')], unreadableFolderCount: 3 }),
      nothingOpen
    );

    expect(outcome.note).toEqual({
      tone: 'danger',
      text: `work isn’t a Bruno collection. ${HINT} Bruno couldn’t read 3 folders inside it.`
    });
  });

  it('says how many collections inside cannot be opened when none of them can', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder')], brokenCollectionPaths: ['/work/api', '/work/billing'] }),
      nothingOpen
    );

    expect(outcome).toEqual({
      type: 'message',
      note: { tone: 'warning', text: 'work has no collections Bruno can open. 2 collections were skipped because their config can’t be read.' }
    });
  });

  it('lists the collections that can be opened and counts the one that cannot', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [billing.path])], collections: [billing], brokenCollectionPaths: [api.path] }),
      nothingOpen
    );

    expect(outcome.collections).toEqual([billing]);
    expect(outcome.note).toEqual({
      tone: 'warning',
      text: 'Show this folder in My computer tab every time? 1 collection was skipped because its config can’t be read.'
    });
  });

  it('lists what it found and warns about the folders inside it could not read', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path])], collections: [api], unreadableFolderCount: 1 }),
      nothingOpen
    );

    expect(outcome.collections).toEqual([api]);
    expect(outcome.note).toEqual({
      tone: 'warning',
      text: 'Show this folder in My computer tab every time? Bruno couldn’t read 1 folder inside it.'
    });
  });

  it('warns that collections may be missing when the search stopped early', () => {
    const empty = getFolderSearchOutcome(searchResult({ folders: [folder('/', 'folder')], stoppedEarly: true }), nothingOpen);
    const listed = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path])], collections: [api], stoppedEarly: true }),
      nothingOpen
    );

    expect(empty.note).toEqual({ tone: 'danger', text: `/ isn’t a Bruno collection. ${HINT} ${STOPPED_EARLY}` });
    expect(listed.note.tone).toBe('warning');
    expect(listed.note.text).toContain(STOPPED_EARLY);
  });

  it('warns that folders inside could not be read when it lists the collections it found', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path])], collections: [api], unreadableFolderCount: 2 }),
      nothingOpen
    );

    expect(outcome.note).toEqual({
      tone: 'warning',
      text: 'Show this folder in My computer tab every time? Bruno couldn’t read 2 folders inside it.'
    });
  });
});

describe('getFolderSearchOutcome with files dropped along with folders', () => {
  it('adds them to the note of a list', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path])], collections: [api] }),
      nothingOpen,
      2
    );

    expect(outcome.note.text).toBe(
      'Show this folder in My computer tab every time? 2 dropped files weren’t opened. Use Import file or URL to import them.'
    );
  });

  it('adds them to the note that asks to show several folders, keeping the folders it asks about', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path]), folder('/shop', 'folder', [orders.path])], collections: [api, orders] }),
      nothingOpen,
      1
    );

    expect(outcome.note).toEqual({
      tone: 'info',
      text: '1 dropped file wasn’t opened. Use Import file or URL to import it.',
      foldersToShow: ['/work', '/shop']
    });
  });

  it('adds them to the note of a message', () => {
    const outcome = getFolderSearchOutcome(searchResult({ folders: [folder('/work/notes', 'folder')] }), nothingOpen, 1);

    expect(outcome.note.text).toBe(`notes isn’t a Bruno collection. ${HINT} 1 dropped file wasn’t opened. Use Import file or URL to import it.`);
  });

  it('adds them to the skipped text when the collection opens straight away', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder(api.path, 'collection', [api.path])], collections: [api] }),
      nothingOpen,
      1
    );

    expect(outcome).toEqual({ type: 'open', paths: [api.path], skippedText: '1 dropped file wasn’t opened. Use Import file or URL to import it.' });
  });
});

describe('getFolderSearchOutcome with several folders', () => {
  it('opens every picked collection that is not open yet', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(api.path, 'collection', [api.path]), folder(orders.path, 'collection', [orders.path])],
        collections: [api, orders]
      }),
      new Set([api.path])
    );

    expect(outcome).toEqual({ type: 'open', paths: [orders.path], skippedText: '' });
  });

  it('says which picked folders were skipped and why', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [
          folder(api.path, 'collection', [api.path]),
          folder('/work/docs', 'folder'),
          folder('/work/notes', 'folder'),
          folder('/work/secrets', 'no-access')
        ],
        collections: [api]
      }),
      nothingOpen
    );

    expect(outcome).toEqual({
      type: 'open',
      paths: [api.path],
      skippedText: 'docs, notes aren’t collections, so they were skipped. Bruno couldn’t read secrets.'
    });
  });

  it('says how many picked collections cannot be opened when it opens the rest', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(api.path, 'collection', [api.path]), folder(billing.path, 'broken-collection')],
        collections: [api],
        brokenCollectionPaths: [billing.path]
      }),
      nothingOpen
    );

    expect(outcome).toEqual({ type: 'open', paths: [api.path], skippedText: '1 collection was skipped because its config can’t be read.' });
  });

  it('uses the singular when one picked folder is not a collection', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder(api.path, 'collection', [api.path]), folder('/work/docs', 'folder')], collections: [api] }),
      nothingOpen
    );

    expect(outcome.skippedText).toBe('docs isn’t a collection, so it was skipped.');
  });

  it('switches to the one picked collection when it is already open', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder(api.path, 'collection', [api.path]), folder('/work/docs', 'folder')], collections: [api] }),
      new Set([api.path])
    );

    expect(outcome).toEqual({
      type: 'switch',
      path: api.path,
      name: 'API',
      skippedText: 'docs isn’t a collection, so it was skipped.'
    });
  });

  it('says when every picked collection is already open', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(api.path, 'collection', [api.path]), folder(orders.path, 'collection', [orders.path])],
        collections: [api, orders]
      }),
      new Set([api.path, orders.path])
    );

    expect(outcome).toEqual({ type: 'already-open', paths: [api.path, orders.path], skippedText: '' });
  });

  it('lists everything found and preselects the picked collections when a folder has collections inside', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [
          folder(orders.path, 'collection', [orders.path]),
          folder('/work', 'folder', [api.path, billing.path]),
          folder('/work/docs', 'folder')
        ],
        collections: [orders, api, billing]
      }),
      new Set([billing.path])
    );

    expect(outcome).toEqual({
      type: 'list',
      collections: [orders, api, billing],
      folders: ['/work', orders.path],
      preselect: [orders.path],
      note: {
        tone: 'info',
        text: 'docs isn’t a collection, so it was skipped.',
        foldersToShow: ['/work', orders.path]
      }
    });
  });

  describe('when My computer already searches some of the picked folders', () => {
    const searched = (pickedFolder) => ({ ...pickedFolder, isInSearchLocations: true });

    it('asks to show only the folders it does not search yet', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({
          folders: [searched(folder('/work', 'folder', [api.path, billing.path])), folder('/shop', 'folder', [orders.path])],
          collections: [api, billing, orders]
        }),
        nothingOpen
      );

      expect(outcome.folders).toEqual(['/shop']);
      expect(outcome.note).toEqual({ tone: 'info', text: '', foldersToShow: ['/shop'] });
    });

    it('does not offer a picked collection that it already searches', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({
          folders: [searched(folder(orders.path, 'collection', [orders.path])), folder('/work', 'folder', [api.path, billing.path])],
          collections: [orders, api, billing]
        }),
        nothingOpen
      );

      expect(outcome.folders).toEqual(['/work']);
      expect(outcome.note.foldersToShow).toEqual(['/work']);
    });

    it('asks nothing when it searches every folder, and still says which picked folders were skipped', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({
          folders: [
            searched(folder(orders.path, 'collection', [orders.path])),
            searched(folder('/work', 'folder', [api.path, billing.path])),
            folder('/work/docs', 'folder')
          ],
          collections: [orders, api, billing]
        }),
        nothingOpen
      );

      expect(outcome.folders).toEqual([]);
      expect(outcome.note).toEqual({ tone: 'info', text: 'docs isn’t a collection, so it was skipped.' });
    });

    it('shows no note when it searches every folder and nothing was skipped', () => {
      const outcome = getFolderSearchOutcome(
        searchResult({
          folders: [searched(folder('/work', 'folder', [api.path])), searched(folder('/shop', 'folder', [orders.path]))],
          collections: [api, orders]
        }),
        nothingOpen
      );

      expect(outcome).toEqual({ type: 'list', collections: [api, orders], folders: [], preselect: [], note: null });
    });
  });

  it('warns that folders inside the picked folders could not be read when it lists the collections it found', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(orders.path, 'collection', [orders.path]), folder('/work', 'folder', [api.path])],
        collections: [orders, api],
        unreadableFolderCount: 1
      }),
      nothingOpen
    );

    expect(outcome.note).toEqual({
      tone: 'warning',
      text: 'Bruno couldn’t read 1 folder inside them.',
      foldersToShow: ['/work', orders.path]
    });
  });

  it('preselects every picked collection, including one that is already open', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(orders.path, 'collection', [orders.path]), folder('/work', 'folder', [api.path])],
        collections: [orders, api]
      }),
      new Set([orders.path])
    );

    expect(outcome.preselect).toEqual([orders.path]);
  });

  it('lists the picked collections before the ones found inside folders', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder('/work', 'folder', [api.path, billing.path]), folder(orders.path, 'collection', [orders.path])],
        collections: [api, billing, orders]
      }),
      nothingOpen
    );

    expect(outcome.collections).toEqual([orders, api, billing]);
    expect(outcome.folders).toEqual(['/work', orders.path]);
  });

  it('says the same thing when every collection found is already open', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder('/work', 'folder', [api.path, billing.path]), folder('/shop', 'folder', [orders.path])],
        collections: [api, billing, orders]
      }),
      new Set([api.path, billing.path, orders.path])
    );

    expect(outcome.note.foldersToShow).toEqual(['/work', '/shop']);
  });

  it('lists a collection once when it was found through two picked folders', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work', 'folder', [api.path]), folder('/work/sub', 'folder', [api.path])], collections: [api] }),
      nothingOpen
    );

    expect(outcome.collections).toEqual([api]);
    expect(outcome.note.foldersToShow).toEqual(['/work', '/work/sub']);
  });

  it('lists the collections inside a picked workspace with the picked collections, and preselects none of them', () => {
    const petstoreOrders = { path: '/work/petstore/orders', name: 'Orders' };
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder('/work/petstore', 'workspace', [petstoreOrders.path]), folder(api.path, 'collection', [api.path])],
        collections: [petstoreOrders, api]
      }),
      nothingOpen
    );

    expect(outcome).toEqual({
      type: 'list',
      collections: [api, petstoreOrders],
      folders: ['/work/petstore', api.path],
      preselect: [],
      note: { tone: 'info', text: '', foldersToShow: ['/work/petstore', api.path] }
    });
  });

  it('opens the picked collections without saying a picked workspace without collections was skipped', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/team', 'workspace'), folder(api.path, 'collection', [api.path])], collections: [api] }),
      nothingOpen
    );

    expect(outcome).toEqual({ type: 'open', paths: [api.path], skippedText: '' });
  });

  it('lists the collection of a picked workspace that is a collection too with the picked collections, preselecting none', () => {
    const petstore = { path: '/work/petstore', name: 'Petstore' };
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(petstore.path, 'workspace', [petstore.path]), folder(api.path, 'collection', [api.path])],
        collections: [petstore, api]
      }),
      nothingOpen
    );

    expect(outcome.collections).toEqual([api, petstore]);
    expect(outcome.preselect).toEqual([]);
  });

  it('explains when none of the folders, workspaces included, has a collection', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/team', 'workspace'), folder('/work/notes', 'folder')] }),
      nothingOpen
    );

    expect(outcome).toEqual({ type: 'message', note: { tone: 'danger', text: `None of those folders is a Bruno collection. ${HINT}` } });
  });

  it('explains when none of the folders is a collection', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/docs', 'folder'), folder('/work/notes', 'folder')] }),
      nothingOpen
    );

    expect(outcome).toEqual({ type: 'message', note: { tone: 'danger', text: `None of those folders is a Bruno collection. ${HINT}` } });
  });

  it('warns when the only collections among the folders cannot be opened', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder(billing.path, 'broken-collection'), folder('/work/docs', 'folder')], brokenCollectionPaths: [billing.path] }),
      nothingOpen
    );

    expect(outcome).toEqual({
      type: 'message',
      note: { tone: 'warning', text: 'None of those folders has a collection Bruno can open. 1 collection was skipped because its config can’t be read.' }
    });
  });

  it('warns when some of the folders could not be read and none is a collection', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/docs', 'folder'), folder('/work/secrets', 'no-access')], unreadableFolderCount: 2 }),
      nothingOpen
    );

    expect(outcome.note).toEqual({
      tone: 'danger',
      text: `None of those folders is a Bruno collection. ${HINT} Bruno couldn’t read secrets. Bruno couldn’t read 2 folders inside them.`
    });
  });

  it('explains each picked folder when none of them could be searched', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder('/work/gone', 'not-found'), folder('/work/secrets', 'no-access')] }),
      nothingOpen
    );

    expect(outcome).toEqual({
      type: 'message',
      note: { tone: 'warning', text: 'gone doesn’t exist anymore. Bruno can’t read secrets. Check its permissions.' }
    });
  });

  it('says how many folders inside the picks it could not read when it lists what it found', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(api.path, 'collection', [api.path]), folder('/work', 'folder', [billing.path])],
        collections: [api, billing],
        unreadableFolderCount: 2
      }),
      nothingOpen
    );

    expect(outcome.note).toEqual({
      tone: 'warning',
      text: 'Bruno couldn’t read 2 folders inside them.',
      foldersToShow: ['/work', api.path]
    });
  });

  it('says how many folders inside the picks it could not read when it opens the picked collections', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({ folders: [folder(api.path, 'collection', [api.path]), folder('/work/docs', 'folder')], collections: [api], unreadableFolderCount: 1 }),
      nothingOpen
    );

    expect(outcome.skippedText).toBe('docs isn’t a collection, so it was skipped. Bruno couldn’t read 1 folder inside them.');
  });

  it('adds the stopped-early warning to the skipped text when it opens the picked collections', () => {
    const outcome = getFolderSearchOutcome(
      searchResult({
        folders: [folder(api.path, 'collection', [api.path]), folder('/work/b', 'folder')],
        collections: [api],
        stoppedEarly: true
      }),
      nothingOpen
    );

    expect(outcome.skippedText).toContain(STOPPED_EARLY);
  });
});
