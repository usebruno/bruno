import { collectionsSlice } from './index';

const {
  updateVar,
  setRequestVars,
  setFolderVars,
  setCollectionVars,
  updateItemSettings,
  updateFile,
  saveRequest,
  saveRequests,
  deleteRequestDraft,
  wsResponseReceived,
  toggleSidebarSelection,
  setSidebarSelection,
  clearSidebarSelection,
  setLastClickedSidebarUid,
  collapseItem,
  expandItem
} = collectionsSlice.actions;
const reducer = collectionsSlice.reducer;

const makeStateWith = (item) => ({
  collections: [
    {
      uid: 'col1',
      items: [item]
    }
  ]
});

const inputVars = [
  { uid: 'v1', name: 'numeric', value: 42, enabled: true, dataType: 'number' },
  { uid: 'v2', name: 'explicit_string', value: 'hi', enabled: true, dataType: 'string' },
  { uid: 'v3', name: 'plain', value: 'hello', enabled: true }
];

const assertGuardedVars = (vars) => {
  expect(vars).toHaveLength(3);
  expect(vars[0]).toMatchObject({ name: 'numeric', value: 42, dataType: 'number' });
  expect(vars[1]).toMatchObject({ name: 'explicit_string', value: 'hi' });
  expect(vars[1].dataType).toBeUndefined();
  expect(vars[2]).toMatchObject({ name: 'plain', value: 'hello' });
  expect(vars[2].dataType).toBeUndefined();
};

describe('setRequestVars — strips dataType: \'string\' (implicit default)', () => {
  it('drops a stray string-dataType on request vars and preserves typed datatypes', () => {
    const item = {
      uid: 'item1',
      type: 'http-request',
      request: { vars: { req: [], res: [] } }
    };

    const next = reducer(
      makeStateWith(item),
      setRequestVars({ collectionUid: 'col1', itemUid: 'item1', vars: inputVars, type: 'request' })
    );

    assertGuardedVars(next.collections[0].items[0].draft.request.vars.req);
  });
});

describe('setFolderVars — strips dataType: \'string\' (implicit default)', () => {
  it('drops a stray string-dataType on folder vars and preserves typed datatypes', () => {
    const folder = {
      uid: 'folder1',
      type: 'folder',
      root: { request: { vars: { req: [], res: [] } } }
    };

    const next = reducer(
      makeStateWith(folder),
      setFolderVars({ collectionUid: 'col1', folderUid: 'folder1', vars: inputVars, type: 'request' })
    );

    assertGuardedVars(next.collections[0].items[0].draft.request.vars.req);
  });
});

describe('setCollectionVars — strips dataType: \'string\' (implicit default)', () => {
  it('drops a stray string-dataType on collection vars and preserves typed datatypes', () => {
    const state = {
      collections: [
        {
          uid: 'col1',
          items: [],
          root: { request: { vars: { req: [], res: [] } } }
        }
      ]
    };

    const next = reducer(
      state,
      setCollectionVars({ collectionUid: 'col1', vars: inputVars, type: 'request' })
    );

    assertGuardedVars(next.collections[0].draft.root.request.vars.req);
  });
});

describe('updateFile — does not steal selection on non-selection edits', () => {
  it('editing the description of a non-selected file leaves the selected file selected', () => {
    const item = {
      uid: 'item1',
      type: 'http-request',
      request: {
        body: {
          file: [
            { uid: 'f1', filePath: '/tmp/readme.pdf', contentType: 'application/pdf', selected: true, description: '' },
            { uid: 'f2', filePath: '/tmp/plain.bin', contentType: 'application/octet-stream', selected: false, description: '' }
          ]
        }
      }
    };

    const next = reducer(
      makeStateWith(item),
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: {
          uid: 'f2',
          filePath: '/tmp/plain.bin',
          contentType: 'application/octet-stream',
          description: 'a plain file',
          selected: false
        }
      })
    );

    const files = next.collections[0].items[0].draft.request.body.file;
    const f1 = files.find((p) => p.uid === 'f1');
    const f2 = files.find((p) => p.uid === 'f2');

    expect(f1.selected).toBe(true);
    expect(f2.selected).toBe(false);
    expect(f2.description).toBe('a plain file');
  });
});

describe('wsResponseReceived — disconnecting', () => {
  it('sets response status to DISCONNECTING', () => {
    const item = {
      uid: 'item1',
      type: 'ws-request',
      request: { url: 'ws://localhost:9', body: { ws: [] } },
      response: {
        status: 'CONNECTED',
        statusText: 'CONNECTED',
        responses: []
      },
      requestSent: { timestamp: Date.now() }
    };

    const next = reducer(
      makeStateWith(item),
      wsResponseReceived({
        itemUid: 'item1',
        collectionUid: 'col1',
        eventType: 'disconnecting',
        eventData: {}
      })
    );

    expect(next.collections[0].items[0].response).toMatchObject({
      status: 'DISCONNECTING',
      statusText: 'DISCONNECTING'
    });
  });
});

describe('sidebar selection reducers', () => {
  const baseState = { selectedSidebarUids: [], lastClickedSidebarUid: null };

  it('toggleSidebarSelection adds then removes a uid', () => {
    let state = reducer(baseState, toggleSidebarSelection('a'));
    expect(state.selectedSidebarUids).toEqual(['a']);

    state = reducer(state, toggleSidebarSelection('a'));
    expect(state.selectedSidebarUids).toEqual([]);
  });

  it('setSidebarSelection replaces the selection wholesale', () => {
    const state = reducer(baseState, setSidebarSelection(['a', 'b', 'c']));
    expect(state.selectedSidebarUids).toEqual(['a', 'b', 'c']);
  });

  it('clearSidebarSelection empties the selection and the shift-click anchor', () => {
    const state = reducer(
      { selectedSidebarUids: ['a', 'b'], lastClickedSidebarUid: 'a' },
      clearSidebarSelection()
    );
    expect(state.selectedSidebarUids).toEqual([]);
    expect(state.lastClickedSidebarUid).toBeNull();
  });

  it('setLastClickedSidebarUid sets the shift-click anchor', () => {
    const state = reducer(baseState, setLastClickedSidebarUid('b'));
    expect(state.lastClickedSidebarUid).toBe('b');
  });
});

describe('collapseItem', () => {
  it('collapses a folder without affecting nested items', () => {
    const folder = {
      uid: 'folder1',
      type: 'folder',
      collapsed: false,
      items: [
        {
          uid: 'nested1',
          type: 'folder',
          collapsed: false,
          items: [{ uid: 'req1', type: 'http-request', request: {}, collapsed: false }]
        }
      ]
    };

    const next = reducer(
      makeStateWith(folder),
      collapseItem({ collectionUid: 'col1', itemUid: 'folder1' })
    );

    const [collapsedFolder] = next.collections[0].items;
    expect(collapsedFolder.collapsed).toBe(true);
    expect(collapsedFolder.items[0].collapsed).toBe(false);
    expect(collapsedFolder.items[0].items[0].collapsed).toBe(false);
  });
});

describe('expandItem', () => {
  it('expands a folder without affecting nested items', () => {
    const folder = {
      uid: 'folder1',
      type: 'folder',
      collapsed: true,
      items: [
        {
          uid: 'nested1',
          type: 'folder',
          collapsed: true,
          items: [{ uid: 'req1', type: 'http-request', request: {}, collapsed: true }]
        }
      ]
    };

    const next = reducer(
      makeStateWith(folder),
      expandItem({ collectionUid: 'col1', itemUid: 'folder1' })
    );

    const [expandedFolder] = next.collections[0].items;
    expect(expandedFolder.collapsed).toBe(false);
    expect(expandedFolder.items[0].collapsed).toBe(true);
    expect(expandedFolder.items[0].items[0].collapsed).toBe(true);
  });

  it('expands a request so its response examples render', () => {
    const request = { uid: 'req1', type: 'http-request', request: {}, collapsed: true };

    const next = reducer(
      makeStateWith(request),
      expandItem({ collectionUid: 'col1', itemUid: 'req1' })
    );

    expect(next.collections[0].items[0].collapsed).toBe(false);
  });
});

describe('updateVar — dataType is only changed when the caller says so', () => {
  const itemWithTypedVar = () => ({
    uid: 'item1',
    type: 'http-request',
    request: { vars: { req: [{ uid: 'v1', name: 'count', value: '42', enabled: true, dataType: 'number' }], res: [] } }
  });

  const reqVarsAfter = (payloadVar) =>
    reducer(makeStateWith(itemWithTypedVar()), updateVar({ collectionUid: 'col1', itemUid: 'item1', type: 'request', var: payloadVar }))
      .collections[0].items[0].draft.request.vars.req;

  it('keeps an existing dataType when the payload carries none', () => {
    const vars = reqVarsAfter({ uid: 'v1', name: 'count', value: '43', enabled: true });

    expect(vars[0]).toMatchObject({ value: '43', dataType: 'number' });
  });

  it('clears the dataType when the caller explicitly says string', () => {
    const vars = reqVarsAfter({ uid: 'v1', name: 'count', value: 'abc', enabled: true, dataType: 'string' });

    expect(vars[0]).toMatchObject({ value: 'abc' });
    expect(vars[0].dataType).toBeUndefined();
  });

  it('replaces the dataType when the caller names a different one', () => {
    const vars = reqVarsAfter({ uid: 'v1', name: 'count', value: 'true', enabled: true, dataType: 'boolean' });

    expect(vars[0]).toMatchObject({ value: 'true', dataType: 'boolean' });
  });
});

describe('fileContentTypeCharset setting in updateFile and updateItemSettings', () => {
  it('omits charset when updating a file while settings.fileContentTypeCharset is false', () => {
    const item = {
      uid: 'item1',
      type: 'http-request',
      settings: {
        encodeUrl: false,
        fileContentTypeCharset: false
      },
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '', contentType: '', selected: true, description: '' }
          ]
        }
      }
    };

    const next = reducer(
      makeStateWith(item),
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: {
          uid: 'f1',
          filePath: '/tmp/data.csv',
          contentType: '',
          selected: true
        }
      })
    );

    expect(next.collections[0].items[0].draft.request.body.file[0].contentType).toBe('text/csv');
  });

  it('includes charset by default when updating a file', () => {
    const item = {
      uid: 'item1',
      type: 'http-request',
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '', contentType: '', selected: true, description: '' }
          ]
        }
      }
    };

    const next = reducer(
      makeStateWith(item),
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: {
          uid: 'f1',
          filePath: '/tmp/data.csv',
          contentType: '',
          selected: true
        }
      })
    );

    expect(next.collections[0].items[0].draft.request.body.file[0].contentType).toBe('text/csv; charset=utf-8');
  });

  it('strips auto-detected UTF-8 charset when disabling fileContentTypeCharset and restores untouched values on re-enable', () => {
    const item = {
      uid: 'item1',
      type: 'http-request',
      settings: { encodeUrl: false },
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '/tmp/data.csv', contentType: 'text/csv; charset=utf-8', selected: true },
            { uid: 'f2', filePath: '/tmp/custom.csv', contentType: 'application/vnd.custom', selected: false },
            { uid: 'f3', filePath: '/tmp/latin.csv', contentType: 'text/csv; charset=iso-8859-1', selected: false }
          ]
        }
      }
    };

    const disabled = reducer(
      makeStateWith(item),
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: false }
      })
    );

    const disabledFiles = disabled.collections[0].items[0].draft.request.body.file;
    expect(disabledFiles[0].contentType).toBe('text/csv');
    expect(disabledFiles[1].contentType).toBe('application/vnd.custom');
    expect(disabledFiles[2].contentType).toBe('text/csv; charset=iso-8859-1');

    // Updating non-content-type fields (e.g. description) should not drop restoration tracking.
    const descriptionUpdated = reducer(
      disabled,
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: { ...disabledFiles[0], description: 'CSV payload' }
      })
    );

    const reenabled = reducer(
      descriptionUpdated,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );

    const reenabledFiles = reenabled.collections[0].items[0].draft.request.body.file;
    expect(reenabledFiles[0].contentType).toBe('text/csv; charset=utf-8');
    expect(reenabledFiles[1].contentType).toBe('application/vnd.custom');
    expect(reenabledFiles[2].contentType).toBe('text/csv; charset=iso-8859-1');
  });

  it('does not overwrite explicit or user-edited file contentType values when re-enabling fileContentTypeCharset', () => {
    const preExistingDisabled = {
      uid: 'item1',
      type: 'http-request',
      settings: { encodeUrl: false, fileContentTypeCharset: false },
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '/tmp/data.csv', contentType: 'text/csv', selected: true }
          ]
        }
      }
    };

    const reenabledPreExisting = reducer(
      makeStateWith(preExistingDisabled),
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(reenabledPreExisting.collections[0].items[0].draft.request.body.file[0].contentType).toBe('text/csv');

    const initiallyEnabled = {
      uid: 'item2',
      type: 'http-request',
      settings: { encodeUrl: false, fileContentTypeCharset: true },
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '/tmp/data.csv', contentType: 'text/csv; charset=utf-8', selected: true }
          ]
        }
      }
    };

    const disabled = reducer(
      makeStateWith(initiallyEnabled),
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item2',
        settings: { encodeUrl: false, fileContentTypeCharset: false }
      })
    );
    const edited = reducer(
      disabled,
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item2',
        param: { ...disabled.collections[0].items[0].draft.request.body.file[0], contentType: 'application/csv' }
      })
    );
    const reenabledEdited = reducer(
      edited,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item2',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(reenabledEdited.collections[0].items[0].draft.request.body.file[0].contentType).toBe('application/csv');
  });

  it('preserves saved restoration tracking across edit-then-discard and enable-then-discard sequences', () => {
    const baseItem = {
      uid: 'item1',
      type: 'http-request',
      settings: { encodeUrl: false, fileContentTypeCharset: true },
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '/tmp/data.csv', contentType: 'text/csv; charset=utf-8', selected: true }
          ]
        }
      }
    };

    const disabled = reducer(
      makeStateWith(baseItem),
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: false }
      })
    );
    const saved = reducer(
      disabled,
      saveRequest({
        collectionUid: 'col1',
        itemUid: 'item1',
        savedDraft: JSON.parse(JSON.stringify(disabled.collections[0].items[0].draft))
      })
    );
    expect(saved.collections[0].items[0].draft).toBeNull();
    expect(saved.collections[0].items[0].request.body.file[0].contentType).toBe('text/csv');

    // Sequence 1: disable -> save -> edit row & discard -> re-enable still restores UTF-8 charset
    const editedThenDiscarded = reducer(
      reducer(
        saved,
        updateFile({
          collectionUid: 'col1',
          itemUid: 'item1',
          param: { ...saved.collections[0].items[0].request.body.file[0], description: 'notes', contentType: 'application/csv' }
        })
      ),
      deleteRequestDraft({ collectionUid: 'col1', itemUid: 'item1' })
    );
    const reenabledAfterEditDiscard = reducer(
      editedThenDiscarded,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(reenabledAfterEditDiscard.collections[0].items[0].draft.request.body.file[0].contentType).toBe(
      'text/csv; charset=utf-8'
    );

    // Sequence 2: disable -> save -> re-enable & discard -> re-enable still restores UTF-8 charset
    const enabledThenDiscarded = reducer(
      reducer(
        saved,
        updateItemSettings({
          collectionUid: 'col1',
          itemUid: 'item1',
          settings: { encodeUrl: false, fileContentTypeCharset: true }
        })
      ),
      deleteRequestDraft({ collectionUid: 'col1', itemUid: 'item1' })
    );
    const reenabledAfterEnableDiscard = reducer(
      enabledThenDiscarded,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(reenabledAfterEnableDiscard.collections[0].items[0].draft.request.body.file[0].contentType).toBe(
      'text/csv; charset=utf-8'
    );

    // Sequence 3: disable -> manual edit -> save -> discard -> re-enable preserves the saved manual edit
    const savedEdited = reducer(
      reducer(
        saved,
        updateFile({
          collectionUid: 'col1',
          itemUid: 'item1',
          param: { ...saved.collections[0].items[0].request.body.file[0], contentType: 'text/plain' }
        })
      ),
      saveRequest({
        collectionUid: 'col1',
        itemUid: 'item1',
        savedDraft: {
          ...saved.collections[0].items[0],
          settings: { encodeUrl: false, fileContentTypeCharset: false },
          request: {
            body: {
              mode: 'file',
              file: [
                { uid: 'f1', filePath: '/tmp/data.csv', contentType: 'text/plain', selected: true }
              ]
            }
          }
        }
      })
    );
    const reenabledAfterSavedEdit = reducer(
      reducer(
        savedEdited,
        updateItemSettings({
          collectionUid: 'col1',
          itemUid: 'item1',
          settings: { encodeUrl: false, fileContentTypeCharset: true }
        })
      ),
      deleteRequestDraft({ collectionUid: 'col1', itemUid: 'item1' })
    );
    const finalReenable = reducer(
      reenabledAfterSavedEdit,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(finalReenable.collections[0].items[0].draft.request.body.file[0].contentType).toBe('text/plain');
  });

  it('commits saved tracking snapshots even when draft tracking is cleared before saveRequest or saveRequests completes', () => {
    const baseItem = {
      uid: 'item1',
      type: 'http-request',
      settings: { encodeUrl: false, fileContentTypeCharset: true },
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '/tmp/data.csv', contentType: 'text/csv; charset=utf-8', selected: true }
          ]
        }
      }
    };

    const disabled = reducer(
      makeStateWith(baseItem),
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: false }
      })
    );
    const savedDraft = JSON.parse(JSON.stringify(disabled.collections[0].items[0].draft));
    const savedSnapshot = JSON.parse(JSON.stringify(disabled.autoStrippedFileContentTypes['col1:item1'].draft));

    // Simulate user editing the row before async save completion prunes draft tracking.
    const editedMidSave = reducer(
      disabled,
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: { ...disabled.collections[0].items[0].draft.request.body.file[0], contentType: 'application/csv' }
      })
    );
    expect(editedMidSave.autoStrippedFileContentTypes['col1:item1']).toBeUndefined();

    // Test single saveRequest completion
    const completedSingle = reducer(
      editedMidSave,
      saveRequest({
        collectionUid: 'col1',
        itemUid: 'item1',
        savedDraft,
        savedAutoStrippedFileContentTypes: savedSnapshot
      })
    );
    // Active unedited custom draft stays untouched if toggled without discarding...
    const reenabledWithoutDiscard = reducer(
      completedSingle,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(reenabledWithoutDiscard.collections[0].items[0].draft.request.body.file[0].contentType).toBe('application/csv');

    // ...while discarding the newer edit restores saved tracking and allows re-enable to restore UTF-8 charset
    const discardedSingle = reducer(completedSingle, deleteRequestDraft({ collectionUid: 'col1', itemUid: 'item1' }));
    const reenabledAfterDiscardSingle = reducer(
      discardedSingle,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(reenabledAfterDiscardSingle.collections[0].items[0].draft.request.body.file[0].contentType).toBe(
      'text/csv; charset=utf-8'
    );

    // Test bulk saveRequests completion
    const completedBulk = reducer(
      editedMidSave,
      saveRequests({
        collectionUid: 'col1',
        savedDrafts: [
          {
            itemUid: 'item1',
            savedDraft,
            savedAutoStrippedFileContentTypes: savedSnapshot
          }
        ]
      })
    );
    const discardedBulk = reducer(completedBulk, deleteRequestDraft({ collectionUid: 'col1', itemUid: 'item1' }));
    const reenabledAfterDiscardBulk = reducer(
      discardedBulk,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    expect(reenabledAfterDiscardBulk.collections[0].items[0].draft.request.body.file[0].contentType).toBe(
      'text/csv; charset=utf-8'
    );
  });

  it('tracks auto-detected Content-Type when selecting a file while fileContentTypeCharset is disabled and preserves manual edits', () => {
    const disabledStart = {
      uid: 'item1',
      type: 'http-request',
      settings: { encodeUrl: false, fileContentTypeCharset: false },
      request: {
        body: {
          mode: 'file',
          file: [
            { uid: 'f1', filePath: '', contentType: '', selected: true },
            { uid: 'f2', filePath: '', contentType: '', selected: false }
          ]
        }
      }
    };

    // Select both files while charset inclusion is disabled (auto-derived Content-Type)
    const afterSelect1 = reducer(
      makeStateWith(disabledStart),
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: { uid: 'f1', filePath: '/tmp/data.csv', contentType: '', selected: true }
      })
    );
    const afterSelect2 = reducer(
      afterSelect1,
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: { uid: 'f2', filePath: '/tmp/other.csv', contentType: '', selected: false }
      })
    );
    expect(afterSelect2.collections[0].items[0].draft.request.body.file[0].contentType).toBe('text/csv');
    expect(afterSelect2.collections[0].items[0].draft.request.body.file[1].contentType).toBe('text/csv');

    // Manually edit f2 to a custom type then back to 'text/csv' -> should stay explicit (untracked)
    const afterManualEdit2 = reducer(
      reducer(
        afterSelect2,
        updateFile({
          collectionUid: 'col1',
          itemUid: 'item1',
          param: { uid: 'f2', filePath: '/tmp/other.csv', contentType: 'text/plain', selected: false }
        })
      ),
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: { uid: 'f2', filePath: '/tmp/other.csv', contentType: 'text/csv', selected: false }
      })
    );

    // Non-Content-Type field update on f1 (description) preserves auto-tracking on f1
    const afterDescription1 = reducer(
      afterManualEdit2,
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: { uid: 'f1', filePath: '/tmp/data.csv', contentType: 'text/csv', description: 'CSV payload', selected: true }
      })
    );

    const enabled = reducer(
      afterDescription1,
      updateItemSettings({
        collectionUid: 'col1',
        itemUid: 'item1',
        settings: { encodeUrl: false, fileContentTypeCharset: true }
      })
    );
    const finalFiles = enabled.collections[0].items[0].draft.request.body.file;
    expect(finalFiles[0].contentType).toBe('text/csv; charset=utf-8');
    expect(finalFiles[1].contentType).toBe('text/csv');
  });
});
