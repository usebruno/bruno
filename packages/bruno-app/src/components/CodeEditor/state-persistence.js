/*
 * Saves and restores CodeEditor view state (folds, cursor, selections, undo
 * history, scroll) in localStorage.
 *
 * A tab switch calls CodeMirror's setValue(), which resets all of the above.
 * Each editor's state is saved under its own key and re-applied on mount and
 * tab switch. getHistory()/setHistory() keep Cmd-Z working across switches.
 *
 * The content itself is not saved; it lives in Redux (props.value). If the
 * content changed since the save, folds are still applied (invalid ones are
 * skipped), but history, cursor and selections are not.
 */

import { getLocalStorageValue, setLocalStorageValue, removeLocalStorageValue } from 'utils/common/localStorage';

export const STORAGE_PREFIX = 'persisted::';
export const DEFAULT_PERSISTENCE_SCOPE = 'global';
export const STORAGE_SEGMENT = 'codeeditor';

/*
 * Key format: persisted::<scope>::codeeditor::<key>
 * scope is the tab uid, or 'global' outside a tab.
 */
export const getScopedStorageKey = (scope, key) => {
  const resolvedScope = scope || DEFAULT_PERSISTENCE_SCOPE;
  return `${STORAGE_PREFIX}${resolvedScope}::${STORAGE_SEGMENT}::${key}`;
};

/*
 * Returns the key that identifies this editor's saved state.
 *
 * Built from:
 *   id       - item or collection uid, so each tab has its own state
 *   mode     - separates editors in the same tab (e.g. JSON body vs script)
 *   readOnly - separates the response viewer (ro) from the body editor (rw)
 *
 * Pass a `docKey` prop when these would clash, e.g. the pre-request and
 * post-response script editors share the same item, mode and readOnly.
 */
export const getDocKey = (props) => {
  if (props.docKey) return props.docKey;
  const id = props.item?.uid || props.collection?.uid || 'default';
  const mode = props.mode || 'default';
  const readOnly = props.readOnly ? 'ro' : 'rw';
  return `${id}:${mode}:${readOnly}`;
};

export const readPersistedEditorState = ({ scope, key }) => {
  try {
    const raw = getLocalStorageValue(getScopedStorageKey(scope, key), null);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const writePersistedEditorState = ({ scope, key, state }) => {
  const storageKey = getScopedStorageKey(scope, key);
  if (state == null) {
    removeLocalStorageValue(storageKey);
  } else {
    setLocalStorageValue(storageKey, JSON.stringify(state));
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
   * Restore history, cursor and selections only if the content length still
   * matches. An old undo stack on changed content would let Cmd-Z replay edits
   * that no longer match the text.
   */
  if (contentMatches) {
    if (state.history) {
      try {
        doc.setHistory(state.history);
      } catch (error) {
        console.warn('Failed to restore CodeEditor undo history', error);
      }
    }
    if (state.cursor) {
      try {
        doc.setCursor(state.cursor);
      } catch (error) {
        console.warn('Failed to restore CodeEditor cursor', error);
      }
    }
    if (state.selections && state.selections.length) {
      try {
        doc.setSelections(state.selections);
      } catch (error) {
        console.warn('Failed to restore CodeEditor selections', error);
      }
    }
  }
  /*
   * Folds are applied even if the content changed; invalid ones are skipped.
   * Apply them innermost first (last line first): brace-fold re-scans the line
   * text, and folding the outer block first can stop nested JSON arrays from
   * refolding.
   */
  if (Array.isArray(state.folds) && state.folds.length) {
    const lineCount = editor.lineCount();
    const sorted = state.folds
      .filter((from) => from?.line < lineCount)
      .sort((a, b) => b.line - a.line || b.ch - a.ch);
    editor.operation(() => {
      sorted.forEach((from) => {
        try {
          editor.foldCode(from, null, 'fold');
        } catch (error) {
          console.warn('Failed to restore CodeEditor fold', error);
        }
      });
    });
  }
  if (Number.isFinite(state.scrollY)) {
    editor.scrollTo(null, state.scrollY);
  }
};
