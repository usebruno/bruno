import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import jsyaml from 'js-yaml';
import { IconAlertTriangle, IconLoader2 } from '@tabler/icons';
import Modal from 'components/Modal';
import Portal from 'components/Portal';
import Button from 'ui/Button';
import { isOpenCollection, processOpenCollection } from 'utils/importers/opencollection';

const MAX_LISTED = 200;

const FileList = ({ title, files, testId }) => {
  const [showAll, setShowAll] = useState(false);
  if (!files.length) {
    return null;
  }
  const shown = showAll ? files : files.slice(0, MAX_LISTED);
  return (
    <div className="mt-3" data-testid={testId}>
      <div className="font-medium">{title} ({files.length})</div>
      <ul className="mt-1 max-h-40 overflow-auto font-mono text-xs list-none p-0">
        {shown.map((file) => (
          <li key={file.path} className="flex items-center gap-1">
            {file.locallyChanged ? <IconAlertTriangle size={12} className="text-warning shrink-0" title="Changed locally" /> : null}
            <span>{file.path}</span>
          </li>
        ))}
        {shown.length < files.length ? (
          <li>
            <button type="button" className="text-link" onClick={() => setShowAll(true)} data-testid={`${testId}-show-all`}>
              Show all {files.length}
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
};

const errorMessage = (err) => err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// An OpenCollection file (YAML or JSON) as a sync source, such as the one the documentation Bruno generates lets
// readers download, imported the way the app imports a collection file. fileName names it in errors.
const readCollectionText = async (text, fileName, collectionName) => {
  let data;
  try {
    // YAML also reads flow-style mappings with unquoted keys, which JSON.parse refuses.
    try {
      data = JSON.parse(text);
    } catch {
      data = jsyaml.load(text);
    }
  } catch {
    throw new Error(`${fileName} is not a YAML or JSON file`);
  }
  if (!isOpenCollection(data)) {
    throw new Error(`${fileName} is not an OpenCollection collection`);
  }
  // The collection keeps its own name: it may have been renamed, or given another on import to avoid a clash.
  return { type: 'collection', collection: { ...(await processOpenCollection(data)), name: collectionName } };
};

const isPlainHttp = (url) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  } catch {
    return false;
  }
};

// The source and time of the last sync of a collection, as the main process keeps them; null until loaded.
const useCollectionSyncState = (collectionPath) => {
  const [state, setState] = useState(null);
  useEffect(() => {
    let active = true;
    window.ipcRenderer
      .invoke('renderer:get-collection-sync-state', { collectionPath })
      .then((loaded) => active && setState(loaded))
      .catch((err) => console.error('Collection Sync: reading the sync state failed', err));
    return () => {
      active = false;
    };
  }, [collectionPath]);
  return state;
};

/**
 * Keeps a collection folder up to date from a newer version of the collection, for people who get the collection
 * without Git: its OpenCollection file (YAML or JSON), on a URL or picked from disk.
 * Files the user made, and environments the user changed, are kept.
 */
const CollectionSync = ({ collection, onClose }) => {
  const { ipcRenderer } = window;
  const syncState = useCollectionSyncState(collection.pathname);
  const syncedAt = syncState?.syncedAt;
  // The URL the collection names wins over the one of the last sync, so a publisher can move the archive.
  const savedUrl = collection.brunoConfig?.collectionSync?.sourceUrl || syncState?.sourceUrl || '';
  const [editedUrl, setEditedUrl] = useState(null);
  const sourceUrl = editedUrl ?? savedUrl;
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);
  const [pickedFileName, setPickedFileName] = useState(null);
  const [urlRequested, setUrlRequested] = useState(false);
  const showUrl = urlRequested || Boolean(savedUrl);
  const [changedSinceCheck, setChangedSinceCheck] = useState(false);
  // Counts checks, so a check that finishes after the source changed (a newer check, or an edited URL) is ignored.
  const checkRunRef = useRef(0);

  const close = () => {
    checkRunRef.current += 1;
    ipcRenderer.invoke('renderer:discard-collection-sync', { collectionPath: collection.pathname }).catch(() => {});
    onClose();
  };

  const resetCheck = () => {
    checkRunRef.current += 1;
    setChecking(false);
    setError(null);
    setResult(null);
    setChangedSinceCheck(false);
  };

  const check = async (readSource) => {
    resetCheck();
    const run = checkRunRef.current;
    setChecking(true);
    try {
      const source = await readSource();
      // The source changed while it was read (an edited URL, another check): this check is no longer wanted.
      if (run !== checkRunRef.current) {
        return;
      }
      const checked = await ipcRenderer.invoke('renderer:check-collection-sync', {
        collectionUid: collection.uid,
        collectionPath: collection.pathname,
        source
      });
      if (run === checkRunRef.current) {
        setResult(checked);
      }
    } catch (err) {
      if (run === checkRunRef.current) {
        console.error('Collection Sync: checking for updates failed', err);
        setError(errorMessage(err));
      }
    } finally {
      if (run === checkRunRef.current) {
        setChecking(false);
      }
    }
  };

  const checkUrl = () => check(async () => {
    setPickedFileName(null);
    const url = sourceUrl.trim();
    // A blob: link only exists in the browser tab that made it, for a download.
    if (/^blob:/i.test(url)) {
      throw new Error('A blob: link only works in the browser that made it. Download the file and use Choose file… instead.');
    }
    const text = await ipcRenderer.invoke('renderer:download-collection-sync-file', {
      collectionUid: collection.uid,
      collectionPath: collection.pathname,
      url
    });
    return { ...(await readCollectionText(text, url, collection.name)), sourceUrl: url };
  });

  const checkPickedFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setPickedFileName(file.name);
      check(async () => readCollectionText(await file.text(), file.name, collection.name));
    }
  };

  const apply = async () => {
    if (!result || checking) {
      return;
    }
    const run = checkRunRef.current;
    setApplying(true);
    try {
      const applied = await ipcRenderer.invoke('renderer:apply-collection-sync', { collectionPath: collection.pathname, checkId: result.checkId });
      if (applied.changed && run !== checkRunRef.current) {
        // The source was changed meanwhile: this plan is for the old one.
        setApplying(false);
        return;
      }
      if (applied.changed) {
        // The collection changed since the check: show what an update does now, and let the user confirm again.
        setResult(applied);
        setChangedSinceCheck(true);
        setApplying(false);
        return;
      }
      if (applied.skipped?.length) {
        toast(`Collection updated. Left alone because they changed during the update: ${applied.skipped.join(', ')}. Check again to update them.`, { duration: 8000 });
      } else {
        toast.success('Collection updated');
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setApplying(false);
    }
  };

  const plan = result?.plan;
  const added = plan ? plan.added.map((file) => ({ path: file })) : [];
  const changeCount = plan ? plan.added.length + plan.updated.length + plan.removed.length : 0;
  // A first sync with nothing to change still records the source, so later updates can remove what it drops.
  const canApply = Boolean(plan) && (changeCount > 0 || result.firstSync) && !applying && !checking;
  const locallyChanged = plan ? [...plan.updated, ...plan.removed].filter((file) => file.locallyChanged).length : 0;

  return (
    <Portal>
      <Modal
        size="md"
        title="Collection Sync"
        confirmText={applying ? 'Updating…' : 'Update collection'}
        handleConfirm={apply}
        // Update writes and removes files: only its own button runs it, never Enter on Cancel, Show all or the URL.
        confirmOnEnter={false}
        handleCancel={close}
        confirmDisabled={!canApply}
        dataTestId="collection-sync"
        footerLeft={syncedAt ? <span className="text-xs opacity-70">Last synced {new Date(syncedAt).toLocaleString()}</span> : null}
      >
        <form
          className="bruno-form"
          onSubmit={(e) => {
            e.preventDefault(); checkUrl();
          }}
        >
          <p className="mb-3">
            Updates this collection to a newer version. Environments you changed and files you created stay as they are.
          </p>
          <label className="block font-medium">From a downloaded file</label>
          <div className="flex items-center gap-2 mt-2">
            <Button type="button" color="primary" disabled={checking} onClick={() => fileInputRef.current?.click()} data-testid="collection-sync-pick-file">
              Choose file…
            </Button>
            {checking && pickedFileName ? (
              <span className="flex items-center gap-1 text-xs" data-testid="collection-sync-reading">
                <IconLoader2 size={14} className="animate-spin" /> Reading {pickedFileName}…
              </span>
            ) : (
              <span className="text-xs opacity-70" data-testid="collection-sync-picked">
                {pickedFileName || 'The collection file (.yml or .json)'}
              </span>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".yml,.yaml,.json"
              className="hidden"
              onChange={checkPickedFile}
              data-testid="collection-sync-file"
            />
          </div>
          {showUrl ? (
            <label htmlFor="collection-sync-url" className="block font-medium mt-4">Or from a URL</label>
          ) : (
            <button type="button" className="text-link text-xs mt-4" onClick={() => setUrlRequested(true)} data-testid="collection-sync-show-url">
              Update from a URL instead
            </button>
          )}
          <div className={showUrl ? 'flex gap-2 mt-2' : 'hidden'}>
            <input
              id="collection-sync-url"
              type="text"
              className="block textbox w-full"
              placeholder="https://example.com/collection.yml"
              value={sourceUrl}
              disabled={applying}
              onChange={(e) => {
                setEditedUrl(e.target.value); resetCheck();
              }}
              data-testid="collection-sync-url"
              autoComplete="off"
              spellCheck="false"
            />
            <Button type="submit" color="secondary" disabled={!sourceUrl.trim() || checking} data-testid="collection-sync-check">
              {checking ? <IconLoader2 size={14} className="animate-spin" /> : 'Check for updates'}
            </Button>
          </div>
          {showUrl && isPlainHttp(sourceUrl.trim()) ? (
            <div className="flex items-center gap-2 mt-2 text-xs text-warning" data-testid="collection-sync-http-warning">
              <IconAlertTriangle size={14} className="shrink-0" />
              <span>This URL is not https: anyone on the network could change the collection, including its scripts, on the way.</span>
            </div>
          ) : null}
        </form>

        {error ? (
          <div className="flex items-center gap-2 mt-3 text-warning" data-testid="collection-sync-error">
            <IconAlertTriangle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {changedSinceCheck ? (
          <div className="flex items-center gap-2 mt-3 text-warning" data-testid="collection-sync-changed-since-check">
            <IconAlertTriangle size={16} className="shrink-0" />
            <span>The collection changed since the check. Review the changes below and update again.</span>
          </div>
        ) : null}

        {plan && !changeCount ? (
          <div className="mt-3" data-testid="collection-sync-up-to-date">
            {result.firstSync
              ? 'The collection already matches this version. Update to keep it in sync with this source from now on.'
              : 'The collection is up to date.'}
          </div>
        ) : null}

        {plan && changeCount ? (
          <div data-testid="collection-sync-changes">
            {locallyChanged ? (
              <div className="flex items-center gap-2 mt-3 text-warning">
                <IconAlertTriangle size={16} className="shrink-0" />
                <span>{locallyChanged} file(s) you changed since the last sync will be overwritten or removed.</span>
              </div>
            ) : null}
            <FileList title="Added" files={added} testId="collection-sync-added" />
            <FileList title="Updated" files={plan.updated} testId="collection-sync-updated" />
            <FileList title="Removed" files={plan.removed} testId="collection-sync-removed" />
          </div>
        ) : null}

        {plan?.conflicts?.length ? (
          <div className="mt-3 text-xs text-warning" data-testid="collection-sync-conflicts">
            Left out, because files of yours are in the way: {plan.conflicts.join(', ')}.
          </div>
        ) : null}

        {plan?.kept.length ? (
          <div className="mt-3 text-xs opacity-70">
            Your environments are kept as they are: {plan.kept.map((file) => file.replace(/^environments\//, '')).join(', ')}.
          </div>
        ) : null}
      </Modal>
    </Portal>
  );
};

export default CollectionSync;
