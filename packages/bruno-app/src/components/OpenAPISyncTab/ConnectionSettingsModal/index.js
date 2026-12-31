import { useState } from 'react';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import Button from 'ui/Button';
import Modal from 'components/Modal';
import { isHttpUrl } from 'utils/url/index';
import { getAbsoluteFilePath } from 'utils/common/path';
import { findApiSpecByPathname } from 'utils/api-specs';
import useWorkspaceApiSpecs from 'hooks/useWorkspaceApiSpecs';
import SpecSourcePicker from 'components/OpenAPISyncTab/SpecSourcePicker';
import { isSpecSourceReady } from 'components/OpenAPISyncTab/SpecSourcePicker/utils';
import { AUTO_CHECK_INTERVALS } from 'components/OpenAPISyncTab/utils';

const resolveInitialSource = (sourceUrl, collectionPath, workspaceSpecs) => {
  const source = (sourceUrl || '').trim();
  if (isHttpUrl(source)) {
    return { mode: 'url', sources: { workspace: '', url: source, file: '' } };
  }

  const filePath = source && collectionPath ? getAbsoluteFilePath(collectionPath, source) : source;
  if (findApiSpecByPathname(workspaceSpecs, filePath)) {
    return { mode: 'workspace', sources: { workspace: filePath, url: '', file: '' } };
  }
  return { mode: 'file', sources: { workspace: '', url: '', file: filePath } };
};

const ConnectionSettingsModal = ({ collection, sourceUrl, onSave, onReviewSource, onDisconnect, onClose }) => {
  const sourceState = useSelector((state) => state.openapiSync?.sourceStates?.[collection.uid]);
  const workspaceSpecs = useWorkspaceApiSpecs();
  const [editedSource, setEditedSource] = useState(null);
  // Saving an unedited source must not approve one the file switched to while the modal was open.
  const [shownSource] = useState(sourceState?.source);
  // Recomputed every render until the first edit, so specs that load after the modal opens still select the Workspace tab.
  const initialSource = resolveInitialSource(sourceUrl, collection?.pathname, workspaceSpecs);
  const { mode, sources } = editedSource || initialSource;
  const editSource = (update) => setEditedSource((current) => update(current || initialSource));
  const [autoCheck, setAutoCheck] = useState(sourceState?.status === 'approved' ? sourceState.autoCheck : true);
  const [checkInterval, setCheckInterval] = useState(sourceState?.autoCheckInterval || 5);
  const [isSaving, setIsSaving] = useState(false);

  const effectiveSource = sources[mode].trim();
  const canSave = isSpecSourceReady(mode, effectiveSource, workspaceSpecs);

  const handleSave = async () => {
    // Saving an unchanged, unapproved source goes through the review instead of approving it here.
    if (!editedSource && (sourceState?.status === 'pending' || sourceState?.status === 'dismissed')) {
      onReviewSource({ autoCheck, autoCheckInterval: checkInterval });
      return;
    }
    setIsSaving(true);
    try {
      await onSave({
        sourceUrl: effectiveSource,
        autoCheck,
        autoCheckInterval: checkInterval,
        ...(!editedSource && { expectedSource: shownSource })
      });
      onClose();
    } catch (_) {
      // caller (handleSaveSettings) already shows a toast on failure
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      size="md"
      title="Connection Settings"
      dataTestId="connection-settings-modal"
      hideFooter={true}
      handleCancel={onClose}
    >
      <div className="settings-modal">
        <div className="settings-body">
          <div className="settings-field">
            <div className="settings-label">Spec Source</div>
            <SpecSourcePicker
              variant="settings"
              mode={mode}
              onModeChange={(nextMode) => editSource((current) => ({ ...current, mode: nextMode }))}
              value={sources[mode]}
              onChange={(value) => editSource((current) => ({
                ...current,
                sources: { ...current.sources, [current.mode]: value }
              }))}
              onError={(message) => message && toast.error(message)}
            />
          </div>

          <div className="settings-field">
            <label className="settings-label">Auto-check for updates</label>
            <div className="settings-toggle-row">
              <div className="toggle-info">
                <div className="toggle-description">
                  Automatically check for spec changes at a regular interval
                </div>
              </div>
              <button
                className={`toggle-switch ${autoCheck ? 'active' : ''}`}
                onClick={() => setAutoCheck(!autoCheck)}
                type="button"
              >
                <span className="toggle-knob" />
              </button>
            </div>
          </div>

          {autoCheck && (
            <div className="settings-field">
              <label className="settings-label">Check interval</label>
              <div className="interval-buttons">
                {AUTO_CHECK_INTERVALS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className={checkInterval === mins ? 'active' : ''}
                    onClick={() => setCheckInterval(mins)}
                  >
                    {mins} min
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="settings-footer">
          <button className="disconnect-link" onClick={onDisconnect} type="button">
            Disconnect sync
          </button>
          <div className="settings-actions">
            <Button variant="ghost" color="secondary" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={handleSave} loading={isSaving} disabled={!canSave || isSaving}>Save</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default ConnectionSettingsModal;
