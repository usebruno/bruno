/*
 * Saves and restores a CodeEditor's folds, cursor, selection, undo history and scroll.
 * Switching tabs replaces the editor's content, which would lose all of these.
 * They are stored in indexdbStorage under one key per editor and applied again
 * when the editor mounts or switches back. The content itself is not stored here.
 * It comes from Redux (props.value).
 */

import { INDEXDB_KEY_PREFIX, getIndexdbValue, setIndexdbValue, removeIndexdbValue } from 'utils/common/indexdbStorage';

export const DEFAULT_PERSISTENCE_SCOPE = 'global';
export const STORAGE_SEGMENT = 'codeeditor';

export const getScopedStorageKey = (scope, key) => {
  const resolvedScope = scope || DEFAULT_PERSISTENCE_SCOPE;
  return `${INDEXDB_KEY_PREFIX}${resolvedScope}::${STORAGE_SEGMENT}::${key}`;
};

/*
 * The key an editor's state is saved under: "<item or collection uid>:<mode>:<ro|rw>".
 * Editors that would get the same key (e.g. pre-request and post-response scripts)
 * pass their own `docKey` prop instead.
 */
export const getDocKey = (props) => {
  if (props.docKey) return props.docKey;
  const id = props.item?.uid || props.collection?.uid || 'default';
  const mode = props.mode || 'default';
  const readOnly = props.readOnly ? 'ro' : 'rw';
  return `${id}:${mode}:${readOnly}`;
};

export const readPersistedEditorState = ({ scope, key }) => getIndexdbValue(getScopedStorageKey(scope, key)) ?? null;

export const writePersistedEditorState = ({ scope, key, state }) => {
  const storageKey = getScopedStorageKey(scope, key);
  if (state == null) {
    removeIndexdbValue(storageKey);
  } else {
    setIndexdbValue(storageKey, state);
  }
};

export const captureViewState = (editor) => {
  if (!editor) return null;
  const folds = editor
    .getAllMarks()
    .filter((m) => m.__isFold)
    .map((m) => m.find())
    .filter(Boolean)
    .map((range) => range.from);
  return {
    folds,
    scrollY: editor.getScrollInfo().top
  };
};

export const captureEditorState = (editor) => {
  if (!editor) return null;
  const doc = editor.getDoc();
  return {
    contentLength: doc.getValue().length,
    cursor: doc.getCursor(),
    selections: doc.listSelections(),
    history: doc.getHistory(),
    ...captureViewState(editor)
  };
};

export const applyEditorState = (editor, state, currentContent) => {
  if (!editor || !state) return;
  const doc = editor.getDoc();
  const contentMatches = state.contentLength === (currentContent || '').length;

  /*
   * Restore undo history, cursor and selection only if the content length is unchanged.
   * Otherwise they would point at text that is no longer there.
   */
  if (contentMatches) {
    if (state.history) {
      try { doc.setHistory(state.history); } catch {}
    }
    if (state.cursor) {
      try { doc.setCursor(state.cursor); } catch {}
    }
    if (state.selections && state.selections.length) {
      try { doc.setSelections(state.selections); } catch {}
    }
  }
  /*
   * Folds are restored either way, and a fold that no longer fits is skipped.
   * The innermost folds go first, or nested JSON arrays can fail to fold again.
   */
  if (state.folds && state.folds.length) {
    const sorted = [...state.folds].sort(
      (a, b) => b.line - a.line || b.ch - a.ch
    );
    editor.operation(() => {
      sorted.forEach((from) => {
        try {
          editor.foldCode(from, null, 'fold');
        } catch {}
      });
    });
  }
  if (state.scrollY != null) {
    try { editor.scrollTo(null, state.scrollY); } catch {}
  }
};
