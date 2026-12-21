import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  IconAlertTriangle,
  IconDeviceFloppy,
  IconSettings,
  IconFolder,
  IconDatabase,
  IconAppWindow,
  IconExternalLink
} from '@tabler/icons';
import toast from 'react-hot-toast';
import {
  saveRequest,
  saveMultipleRequests,
  saveFile,
  saveMultipleCollections,
  saveMultipleFolders,
  saveEnvironment
} from 'providers/ReduxStore/slices/collections/actions';
import {
  deleteRequestDraft,
  deleteCollectionDraft,
  deleteFolderDraft,
  clearEnvironmentsDraft
} from 'providers/ReduxStore/slices/collections';
import { focusTab } from 'providers/ReduxStore/slices/tabs';
import { isItemARequest } from 'utils/collections';
import { pluralizeWord } from 'utils/common';
import { getInvalidVariableNames } from 'utils/common/variables';
import { isEnvironmentValidationError } from 'utils/environments';
import Modal from 'components/Modal';
import RequestMethod from 'components/Sidebar/Collections/Collection/CollectionItem/RequestMethod';
import Button from 'ui/Button';
import StyledWrapper from './StyledWrapper';

const ICON_PROPS = { size: 16, strokeWidth: 1.5 };

const describeDraft = (draft) => {
  switch (draft.type) {
    case 'collection':
      return { prefix: 'Collection: ', icon: <IconSettings {...ICON_PROPS} /> };
    case 'folder':
      return { prefix: 'Folder: ', icon: <IconFolder {...ICON_PROPS} /> };
    case 'collection-environment':
      return { prefix: 'Collection Environment: ', icon: <IconDatabase {...ICON_PROPS} /> };
    case 'app':
      return { prefix: 'App: ', icon: <IconAppWindow {...ICON_PROPS} /> };
    default:
      return {
        prefix: 'Request: ',
        icon: <RequestMethod item={draft.draft ? { ...draft, request: draft.draft.request } : draft} />
      };
  }
};

const findDraftTab = (tabs, draft) => {
  switch (draft.type) {
    case 'collection':
      return tabs.find((tab) => tab.uid === draft.collectionUid);
    case 'folder':
      return tabs.find((tab) => tab.uid === draft.folderUid);
    case 'collection-environment':
      return tabs.find((tab) => tab.collectionUid === draft.collectionUid && tab.type === 'environment-settings');
    default:
      return tabs.find((tab) => tab.uid === draft.uid);
  }
};

const MigrationDraftsStep = ({ drafts, onBack, onResolved, onExit }) => {
  const dispatch = useDispatch();
  const tabs = useSelector((state) => state.tabs.tabs);
  const [isResolvingDrafts, setIsResolvingDrafts] = useState(false);

  const transientRequestDrafts = drafts.filter((d) => isItemARequest(d) && d.isTransient);
  const totalDraftsCount = drafts.length;

  const handleBack = () => {
    if (isResolvingDrafts) return;
    onBack();
  };

  const handleDiscardAllDrafts = () => {
    if (isResolvingDrafts) return;
    drafts.forEach((draft) => {
      switch (draft.type) {
        case 'collection':
          dispatch(deleteCollectionDraft({ collectionUid: draft.collectionUid }));
          break;
        case 'folder':
          dispatch(deleteFolderDraft({ collectionUid: draft.collectionUid, folderUid: draft.folderUid }));
          break;
        case 'collection-environment':
          dispatch(clearEnvironmentsDraft({ collectionUid: draft.collectionUid }));
          break;
        default:
          dispatch(deleteRequestDraft({ collectionUid: draft.collectionUid, itemUid: draft.uid }));
          break;
      }
    });
    onResolved();
  };

  const handleSaveAllDrafts = async () => {
    if (isResolvingDrafts) return;
    setIsResolvingDrafts(true);
    try {
      const collectionLevelDrafts = drafts.filter((d) => d.type === 'collection');
      const folderDrafts = drafts.filter((d) => d.type === 'folder');
      const requestDrafts = drafts.filter(
        (d) => (isItemARequest(d) || d.type === 'app') && !d.isTransient && !d.isFileContent
      );
      const fileDrafts = drafts.filter((d) => d.isFileContent);
      const environmentDrafts = drafts.filter((d) => d.type === 'collection-environment');

      if (collectionLevelDrafts.length > 0) {
        await dispatch(saveMultipleCollections(collectionLevelDrafts));
      }

      if (folderDrafts.length > 0) {
        await dispatch(saveMultipleFolders(folderDrafts));
      }

      if (requestDrafts.length > 0) {
        await dispatch(saveMultipleRequests(requestDrafts));
      }

      for (const draft of fileDrafts) {
        await dispatch(saveFile(draft.draft.raw, draft.uid, draft.collectionUid, true));
      }

      if (transientRequestDrafts.length > 0) {
        await Promise.all(
          transientRequestDrafts.map((draft) =>
            dispatch(saveRequest(draft.uid, draft.collectionUid, true)).catch(() => null)
          )
        );
        return;
      }

      let hasSkippedEnvs = false;
      for (const draft of environmentDrafts) {
        const invalidNames = getInvalidVariableNames(draft.variables);
        if (invalidNames.length > 0) {
          hasSkippedEnvs = true;
          toast.error(`Cannot save environment "${draft.name}": invalid variable name(s) — ${invalidNames.join(', ')}`);
          continue;
        }

        try {
          await dispatch(saveEnvironment(draft.variables, draft.environmentUid, draft.collectionUid));
        } catch (err) {
          hasSkippedEnvs = true;
          toast.error(
            isEnvironmentValidationError(err)
              ? `Cannot save environment "${draft.name}": ${err.message}`
              : `Failed to save environment "${draft.name}"`
          );
        }
      }

      if (hasSkippedEnvs) {
        return;
      }

      onResolved();
    } catch (error) {
      toast.error('Failed to save changes');
    } finally {
      setIsResolvingDrafts(false);
    }
  };

  const goToTab = (event, tabUid) => {
    event.stopPropagation();
    dispatch(focusTab({ uid: tabUid }));
    onExit();
  };

  const handleSaveTransient = (draft) => {
    dispatch(saveRequest(draft.uid, draft.collectionUid)).catch(() => {});
  };

  return (
    <StyledWrapper>
      <Modal
        size="md"
        title="Unsaved changes"
        dataTestId="migration-drafts-step"
        handleCancel={handleBack}
        disableEscapeKey={true}
        disableCloseOnOutsideClick={true}
        closeModalFadeTimeout={150}
        hideFooter={true}
      >
        <div className="flex items-center">
          <IconAlertTriangle size={32} strokeWidth={1.5} className="text-yellow-600" />
          <h1 className="ml-2 text-lg font-medium" data-testid="migration-drafts-title">Hold on..</h1>
        </div>
        <p className="mt-4" data-testid="migration-drafts-summary">
          You have unsaved changes in <span className="font-medium">{totalDraftsCount}</span>{' '}
          {pluralizeWord('item', totalDraftsCount)}. Save or discard them before migrating.
        </p>

        <ul className="unsaved-items-list mt-4" data-testid="unsaved-items-list">
          {drafts.map((draft, index) => {
            const { prefix, icon } = describeDraft(draft);
            const tab = findDraftTab(tabs, draft);
            return (
              <li
                key={`${draft.type || 'request'}-${draft.uid || draft.folderUid || draft.environmentUid || draft.collectionUid}-${index}`}
                className="group flex items-center gap-1 px-1.5 py-1.5 text-xs"
                data-testid="migration-drafts-item"
              >
                <span className="unsaved-item-icon shrink-0 flex items-center justify-center">{icon}</span>
                <span className="truncate">
                  {prefix}
                  {draft.name || draft.filename}
                </span>
                {tab && !isResolvingDrafts && (
                  <button
                    type="button"
                    className="unsaved-item-go-to-tab ml-1 shrink-0 invisible group-hover:visible"
                    title="Inspect tab"
                    aria-label="Inspect tab"
                    data-testid="migration-drafts-go-to-tab"
                    onClick={(event) => goToTab(event, tab.uid)}
                  >
                    <IconExternalLink size={16} strokeWidth={1.5} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        {transientRequestDrafts.length > 0 && (
          <div className="mt-4">
            <p className="text-xs mb-2">
              Transient requests need to be saved individually before migrating.
            </p>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {transientRequestDrafts.map((item) => (
                <div
                  key={item.uid}
                  className="flex items-center justify-between py-2 px-3 transient-item"
                  data-testid="migration-drafts-transient-row"
                  data-transient-name={item.name}
                >
                  <span className="text-sm truncate mr-3">{item.name}</span>
                  <Button
                    data-testid="migration-drafts-transient-save"
                    color="primary"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleSaveTransient(item)}
                    icon={<IconDeviceFloppy size={14} strokeWidth={1.5} />}
                  >
                    Save
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-between mt-6">
          <div>
            <Button
              data-testid="migration-drafts-discard-all"
              color="danger"
              onClick={handleDiscardAllDrafts}
              disabled={isResolvingDrafts}
            >
              Discard All
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              data-testid="migration-drafts-back"
              color="secondary"
              variant="ghost"
              onClick={handleBack}
              disabled={isResolvingDrafts}
            >
              Back
            </Button>
            <Button
              data-testid="migration-drafts-save-all"
              onClick={handleSaveAllDrafts}
              disabled={isResolvingDrafts || transientRequestDrafts.length > 0}
            >
              {isResolvingDrafts ? 'Saving…' : totalDraftsCount > 1 ? 'Save All and Migrate' : 'Save and Migrate'}
            </Button>
          </div>
        </div>
      </Modal>
    </StyledWrapper>
  );
};

export default MigrationDraftsStep;
