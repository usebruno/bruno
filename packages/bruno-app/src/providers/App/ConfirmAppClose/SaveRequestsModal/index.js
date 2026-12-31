import React, { useEffect, useMemo } from 'react';
import each from 'lodash/each';
import filter from 'lodash/filter';
import groupBy from 'lodash/groupBy';
import partition from 'lodash/partition';
import sortBy from 'lodash/sortBy';
import { useSelector } from 'react-redux';
import { useDispatch } from 'react-redux';
import { findCollectionByUid, flattenItems, isItemARequest, hasRequestChanges, findEnvironmentInCollection } from 'utils/collections';
import { pluralizeWord } from 'utils/common';
import { getInvalidVariableNames } from 'utils/common/variables';
import { isEnvironmentValidationError } from 'utils/environments';
import { completeQuitFlow } from 'providers/ReduxStore/slices/app';
import { saveRequest, saveMultipleRequests, saveMultipleCollections, saveMultipleFolders, saveEnvironment, closeTabs } from 'providers/ReduxStore/slices/collections/actions';
import { saveGlobalEnvironment, clearGlobalEnvironmentDraft } from 'providers/ReduxStore/slices/global-environments';
import { focusTab } from 'providers/ReduxStore/slices/tabs';
import { selectTabs, selectTabsOfAllBars } from 'src/selectors/tab';
import { deleteRequestDraft, deleteCollectionDraft, deleteFolderDraft, clearEnvironmentsDraft, removeMockResponseEditor } from 'providers/ReduxStore/slices/collections';
import { saveApiSpecToFile, clearApiSpecDraft } from 'providers/ReduxStore/slices/apiSpec';
import { saveMockResponseEditor } from 'providers/ReduxStore/slices/mock-server/actions';
import { API_SPEC_TAB_TYPE, findApiSpecByPathname, hasUnsavedApiSpecChanges } from 'utils/api-specs';
import { hasUnsavedMockResponseChanges } from 'utils/mock-server/mock-responses/editor';
import { IconAlertTriangle, IconSettings, IconFolder, IconDatabase, IconWorld, IconAppWindow, IconFileCode, IconExternalLink, IconServer2 } from '@tabler/icons';
import RequestMethod from 'components/Sidebar/Collections/Collection/CollectionItem/RequestMethod';
import Modal from 'ui/Modal';
import StyledWrapper from './StyledWrapper';
import Button from 'ui/Button';
import toast from 'react-hot-toast';

const SaveRequestsModal = ({ onClose, forceCloseTabs = false, tabUidsToClose = [] }) => {
  const collections = useSelector((state) => state.collections.collections);
  const tabs = useSelector(forceCloseTabs ? selectTabs : selectTabsOfAllBars);
  const onScreenTabs = useSelector(selectTabs);
  const globalEnvironments = useSelector((state) => state.globalEnvironments.globalEnvironments);
  const globalEnvironmentDraft = useSelector((state) => state.globalEnvironments.globalEnvironmentDraft);
  const apiSpecs = useSelector((state) => state.apiSpec.apiSpecs);
  const mockResponseEditors = useSelector((state) => state.collections.mockResponseEditors);
  const dispatch = useDispatch();

  const allDrafts = useMemo(() => {
    const requestDrafts = [];
    const collectionDrafts = [];
    const folderDrafts = [];
    const environmentDrafts = [];
    const appDrafts = [];
    const apiSpecDrafts = [];
    const mockResponseDrafts = [];
    const relevantTabs = forceCloseTabs ? tabs.filter((t) => tabUidsToClose.includes(t.uid)) : tabs;
    const tabsByCollection = groupBy(relevantTabs, (t) => t.collectionUid);
    const isTabClosing = (uid) => {
      if (!forceCloseTabs) {
        // Quitting the app: every draft is at stake, not just the ones with a closing tab
        return true;
      }

      return relevantTabs.some((item) => item.uid === uid);
    };

    Object.keys(tabsByCollection).forEach((collectionUid) => {
      const collection = findCollectionByUid(collections, collectionUid);
      if (collection) {
        // Check for collection draft
        if (collection.draft && isTabClosing(collectionUid)) {
          collectionDrafts.push({
            type: 'collection',
            name: collection.name,
            collectionUid: collectionUid,
            tabIndex: relevantTabs.findIndex((t) => t.uid === collectionUid)
          });
        }

        // Check for collection environment draft
        if (collection.environmentsDraft && (!forceCloseTabs || tabsByCollection[collectionUid].some((t) => t.type === 'environment-settings'))) {
          const { environmentUid, variables } = collection.environmentsDraft;
          const environment = findEnvironmentInCollection(collection, environmentUid);
          if (environment && variables) {
            environmentDrafts.push({
              type: 'collection-environment',
              name: environment.name,
              environmentUid,
              variables,
              collectionUid: collectionUid,
              tabIndex: relevantTabs.findIndex((t) => t.collectionUid === collectionUid && t.type === 'environment-settings')
            });
          }
        }

        // Check for request and folder drafts
        const items = flattenItems(collection.items);

        // Request drafts
        const requests = filter(items, (item) => isItemARequest(item) && hasRequestChanges(item) && isTabClosing(item.uid));
        each(requests, (draft) => {
          requestDrafts.push({
            ...draft,
            collectionUid: collectionUid,
            tabIndex: relevantTabs.findIndex((t) => t.uid === draft.uid)
          });
        });

        const apps = filter(items, (item) => item.type === 'app' && hasRequestChanges(item) && isTabClosing(item.uid));
        each(apps, (draft) => {
          appDrafts.push({
            ...draft,
            collectionUid: collectionUid,
            tabIndex: relevantTabs.findIndex((t) => t.uid === draft.uid)
          });
        });

        // Folder drafts
        const folders = filter(items, (item) => item.type === 'folder' && item.draft && isTabClosing(item.uid));
        each(folders, (folder) => {
          folderDrafts.push({
            type: 'folder',
            name: folder.name,
            folderUid: folder.uid,
            collectionUid: collectionUid,
            tabIndex: relevantTabs.findIndex((t) => t.uid === folder.uid)
          });
        });
      }
    });

    const seenApiSpecUids = new Set();
    relevantTabs.forEach((tab) => {
      if (tab.type !== API_SPEC_TAB_TYPE) return;

      const apiSpec = findApiSpecByPathname(apiSpecs, tab.apiSpecPathname);
      if (!hasUnsavedApiSpecChanges(apiSpec) || seenApiSpecUids.has(apiSpec.uid)) return;

      seenApiSpecUids.add(apiSpec.uid);
      apiSpecDrafts.push({
        type: 'api-spec',
        name: apiSpec.name || apiSpec.filename,
        uid: apiSpec.uid,
        draft: apiSpec.draft,
        tabIndex: relevantTabs.findIndex((t) => t.type === API_SPEC_TAB_TYPE && t.apiSpecPathname === tab.apiSpecPathname)
      });
    });

    if (forceCloseTabs) {
      relevantTabs.forEach((tab, tabIndex) => {
        if (tab.type === 'mock-response' && hasUnsavedMockResponseChanges(mockResponseEditors[tab.uid], tab.uid)) {
          mockResponseDrafts.push({
            type: 'mock-response',
            name: tab.responseName || tab.tabName || 'Mock Response',
            uid: tab.uid,
            tabIndex
          });
        }
      });
    }

    // The global environment tab belongs to no collection, so it is matched by type rather than uid
    const isGlobalEnvironmentTab = (tab) => tab.type === 'global-environment-settings' || tab.type === 'workspaceEnvironments';
    if (globalEnvironmentDraft && (!forceCloseTabs || relevantTabs.some(isGlobalEnvironmentTab))) {
      const { environmentUid, variables } = globalEnvironmentDraft;
      const environment = globalEnvironments?.find((env) => env.uid === environmentUid);
      if (environment && variables) {
        environmentDrafts.push({
          type: 'global-environment',
          name: environment.name,
          environmentUid,
          variables,
          tabIndex: relevantTabs.findIndex(isGlobalEnvironmentTab)
        });
      }
    }

    const drafts = [...collectionDrafts, ...folderDrafts, ...environmentDrafts, ...appDrafts, ...requestDrafts, ...apiSpecDrafts, ...mockResponseDrafts];

    // A draft can outlive its tab; those have no position, so they follow the ones that do.
    const [draftsWithTab, draftsWithoutTab] = partition(drafts, (draft) => draft.tabIndex !== -1);

    const onScreenTabUids = new Set(onScreenTabs.map((tab) => tab.uid));
    const sortedByTabSequence = [...sortBy(draftsWithTab, 'tabIndex'), ...draftsWithoutTab]
      .map((draft) => {
        const tabUid = relevantTabs[draft.tabIndex]?.uid;
        return { ...draft, tabUid: onScreenTabUids.has(tabUid) ? tabUid : undefined };
      });

    return sortedByTabSequence;
  }, [collections, tabs, onScreenTabs, apiSpecs, mockResponseEditors, globalEnvironments, globalEnvironmentDraft, forceCloseTabs, tabUidsToClose]);

  const totalDraftsCount = allDrafts.length;

  useEffect(() => {
    if (totalDraftsCount === 0) {
      if (forceCloseTabs) {
        dispatch(closeTabs({ tabUids: tabUidsToClose }));
        onClose();
      } else {
        dispatch(completeQuitFlow());
      }
    }
  }, [totalDraftsCount, dispatch, forceCloseTabs, tabUidsToClose]);

  const closeWithoutSave = () => {
    if (forceCloseTabs) {
      // Discard all draft states before closing tabs
      allDrafts.forEach((draft) => {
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
          case 'global-environment':
            dispatch(clearGlobalEnvironmentDraft());
            break;
          case 'api-spec': {
            const isOpenInASurvivingTab = tabs.some(
              (tab) =>
                tab.type === API_SPEC_TAB_TYPE
                && !tabUidsToClose.includes(tab.uid)
                && findApiSpecByPathname(apiSpecs, tab.apiSpecPathname)?.uid === draft.uid
            );
            if (!isOpenInASurvivingTab) {
              dispatch(clearApiSpecDraft({ uid: draft.uid }));
            }
            break;
          }
          case 'mock-response':
            dispatch(removeMockResponseEditor({ responseUid: draft.uid }));
            break;
          default:
            // Request and app drafts both live on collection items.
            dispatch(deleteRequestDraft({ collectionUid: draft.collectionUid, itemUid: draft.uid }));
            break;
        }
      });
      dispatch(closeTabs({ tabUids: tabUidsToClose }));
    } else {
      dispatch(completeQuitFlow());
    }
    onClose();
  };

  const goToTab = (e, tabUid) => {
    e.stopPropagation();
    dispatch(focusTab({ uid: tabUid }));
    onClose();
  };

  const closeWithSave = async () => {
    try {
      // Separate drafts by type
      const collectionDrafts = allDrafts.filter((d) => d.type === 'collection');
      const folderDrafts = allDrafts.filter((d) => d.type === 'folder');
      const requestDrafts = allDrafts.filter((d) => isItemARequest(d) || d.type === 'app');
      const transientRequestDrafts = requestDrafts.filter((d) => d.isTransient);
      const nonTransientRequestDrafts = requestDrafts.filter((d) => !d.isTransient);
      const collectionEnvironmentDrafts = allDrafts.filter((d) => d.type === 'collection-environment');
      const globalEnvironmentDrafts = allDrafts.filter((d) => d.type === 'global-environment');

      const apiSpecDrafts = allDrafts.filter((d) => d.type === 'api-spec');
      let hasSkippedApiSpecs = false;

      if (apiSpecDrafts.length > 0) {
        const results = await Promise.allSettled(
          apiSpecDrafts.map((draft) => dispatch(saveApiSpecToFile({ uid: draft.uid, content: draft.draft, silent: true })))
        );
        const failedApiSpecs = [];
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            failedApiSpecs.push(apiSpecDrafts[index]);
            console.error(`Error saving API spec ${apiSpecDrafts[index].name}:`, result.reason);
          }
        });

        if (failedApiSpecs.length > 0) {
          hasSkippedApiSpecs = true;
          const failedNames = failedApiSpecs.map((draft) => draft.name).join(', ');
          toast.error(`Failed to save ${pluralizeWord('API spec', failedApiSpecs.length)}: ${failedNames}`);
        }
      }

      const mockResponseDrafts = allDrafts.filter((d) => d.type === 'mock-response');
      let hasSkippedMockResponses = false;

      if (mockResponseDrafts.length > 0) {
        const results = await Promise.allSettled(mockResponseDrafts.map((draft) => dispatch(saveMockResponseEditor(draft.uid))));
        const failedMockResponses = mockResponseDrafts.filter((draft, index) => results[index].status === 'rejected');

        if (failedMockResponses.length > 0) {
          hasSkippedMockResponses = true;
          const failedNames = failedMockResponses.map((draft) => draft.name).join(', ');
          toast.error(`Failed to save ${pluralizeWord('mock response', failedMockResponses.length)}: ${failedNames}`);
        }
      }

      // Save all collection drafts
      if (collectionDrafts.length > 0) {
        await dispatch(saveMultipleCollections(collectionDrafts));
      }

      // Save all folder drafts
      if (folderDrafts.length > 0) {
        await dispatch(saveMultipleFolders(folderDrafts));
      }

      // Save all request drafts
      if (nonTransientRequestDrafts.length > 0) {
        await dispatch(saveMultipleRequests(nonTransientRequestDrafts));
      }

      if (transientRequestDrafts.length > 0) {
        await Promise.all(
          transientRequestDrafts.map((draft) =>
            dispatch(saveRequest(draft.uid, draft.collectionUid, true)).catch(() => null)
          )
        );
        if (hasSkippedApiSpecs || hasSkippedMockResponses) {
          return;
        }
        onClose();
        return;
      }

      // Save environment drafts, skipping any with invalid variable names
      const allEnvironmentDrafts = [...collectionEnvironmentDrafts, ...globalEnvironmentDrafts];
      let hasSkippedEnvs = false;

      for (const draft of allEnvironmentDrafts) {
        const invalidNames = getInvalidVariableNames(draft.variables);
        if (invalidNames.length > 0) {
          hasSkippedEnvs = true;
          toast.error(`Cannot save environment "${draft.name}": invalid variable name(s) — ${invalidNames.join(', ')}`);
          continue;
        }

        // Each draft is saved on its own: a rejection here must not abort the drafts queued behind
        // it, and must not carry past the loop and skip the close/quit below.
        try {
          if (draft.type === 'collection-environment') {
            await dispatch(saveEnvironment(draft.variables, draft.environmentUid, draft.collectionUid));
          } else {
            await dispatch(saveGlobalEnvironment({ variables: draft.variables, environmentUid: draft.environmentUid }));
          }
        } catch (err) {
          hasSkippedEnvs = true;
          toast.error(
            isEnvironmentValidationError(err)
              ? `Cannot save environment "${draft.name}": ${err.message}`
              : `Failed to save environment "${draft.name}"`
          );
        }
      }

      if (hasSkippedEnvs || hasSkippedApiSpecs || hasSkippedMockResponses) {
        return;
      }

      if (forceCloseTabs) {
        dispatch(closeTabs({ tabUids: tabUidsToClose }));
      } else {
        dispatch(completeQuitFlow());
      }
      onClose();
    } catch (error) {
      console.error('Error saving drafts:', error);
    }
  };

  if (totalDraftsCount === 0) {
    return null;
  }

  return (
    <Modal
      size="md"
      title="Unsaved changes"
      confirmText="Save and Close"
      cancelText="Close without saving"
      handleCancel={onClose}
      disableEscapeKey={true}
      disableCloseOnOutsideClick={true}
      closeModalFadeTimeout={150}
      hideFooter={true}
    >
      <StyledWrapper>
        <div className="flex items-center">
          <IconAlertTriangle size={32} strokeWidth={1.5} className="text-yellow-600" />
          <h1 className="ml-2 text-lg font-medium">Hold on..</h1>
        </div>
        <p className="mt-4">
          Do you want to save the changes you made to the following{' '}
          <span className="font-medium">{totalDraftsCount}</span> {pluralizeWord('item', totalDraftsCount)}?
        </p>

        <ul className="unsaved-items-list mt-4" data-testid="unsaved-items-list">
          {allDrafts.map((item, index) => {
            const iconProps = { size: 16, strokeWidth: 1.5 };
            let prefix;
            let icon;
            switch (item.type) {
              case 'collection':
                prefix = 'Collection: ';
                icon = <IconSettings {...iconProps} />;
                break;
              case 'folder':
                prefix = 'Folder: ';
                icon = <IconFolder {...iconProps} />;
                break;
              case 'collection-environment':
                prefix = 'Collection Environment: ';
                icon = <IconDatabase {...iconProps} />;
                break;
              case 'global-environment':
                prefix = 'Global Environment: ';
                icon = <IconWorld {...iconProps} />;
                break;
              case 'app':
                prefix = 'App: ';
                icon = <IconAppWindow {...iconProps} />;
                break;
              case 'api-spec':
                prefix = 'API Spec: ';
                icon = <IconFileCode {...iconProps} />;
                break;
              case 'mock-response':
                prefix = 'Mock Response: ';
                icon = <IconServer2 {...iconProps} />;
                break;
              default:
                prefix = 'Request: ';
                icon = <RequestMethod item={item.draft ? { ...item, request: item.draft.request } : item} />;
            }
            return (
              <li key={`${item.type}-${item.collectionUid || item.uid}-${index}`} className="group flex items-center gap-1 px-1.5 py-1.5 text-xs">
                <span className="unsaved-item-icon shrink-0 flex items-center justify-center">{icon}</span>
                <span className="truncate">
                  {prefix}
                  {item.name || item.filename}
                </span>
                {item.tabUid && (
                  <button
                    type="button"
                    className="unsaved-item-go-to-tab ml-1 shrink-0 invisible group-hover:visible"
                    title="Inspect tab"
                    aria-label="Inspect tab"
                    onClick={(e) => goToTab(e, item.tabUid)}
                  >
                    <IconExternalLink size={16} strokeWidth={1.5} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        <div className="flex justify-between mt-6">
          <div>
            <Button color="danger" onClick={closeWithoutSave}>
              Don't Save
            </Button>
          </div>
          <div className="flex gap-2">
            <Button color="secondary" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={closeWithSave}>
              {totalDraftsCount > 1 ? 'Save All' : 'Save'}
            </Button>
          </div>
        </div>
      </StyledWrapper>
    </Modal>
  );
};

export default SaveRequestsModal;
