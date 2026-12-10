import { useState, useRef, useEffect, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  IconCategory,
  IconBox,
  IconChevronDown,
  IconRun,
  IconGauge,
  IconSettings,
  IconDots,
  IconEdit,
  IconX,
  IconCheck,
  IconFolder,
  IconUpload,
  IconServer2,
  IconFileCode,
  IconFileOff,
  IconCode,
  IconAppWindow,
  IconTransform,
  IconVariable,
  IconHome,
  IconTerminal2,
  IconTrash
} from '@tabler/icons';
import IconSparkles from 'components/Icons/IconSparkles';
import OpenAPISyncIcon from 'components/Icons/OpenAPISync';
import { renameWorkspaceAction, exportWorkspaceAction, confirmWorkspaceCreation, cancelWorkspaceCreation } from 'providers/ReduxStore/slices/workspaces/actions';
import { updateWorkspace } from 'providers/ReduxStore/slices/workspaces';
import { showInFolder } from 'providers/ReduxStore/slices/collections/actions';
import { toggleCollectionFileMode } from 'providers/ReduxStore/slices/collections';
import { toggleAiSidebar } from 'providers/ReduxStore/slices/chat';
import { showAiSidebar, toggleVariablesSidebar } from 'providers/ReduxStore/slices/app';
import { selectLoadTest } from 'providers/ReduxStore/slices/load-tests';
import { showMigrateToYmlModal } from 'providers/ReduxStore/slices/collection-migration';
import { findItemInCollection, findItemInCollectionByPathname } from 'utils/collections';
import get from 'lodash/get';
import { selectActiveWorkspace, selectCollectionsWithOpenTabs } from 'src/selectors/collections';
import { selectActiveTab, selectActiveTabUid, selectTabCountsByCollection, selectFirstTabUidByCollection } from 'src/selectors/tab';
import { addTab, focusTab, setTabAppPreview } from 'providers/ReduxStore/slices/tabs';
import { getWorkspaceTab } from 'utils/tabs';
import { uuid } from 'utils/common';
import toast from 'react-hot-toast';
import Dropdown from 'components/Dropdown';
import MenuDropdown from 'ui/MenuDropdown';
import RemoveWorkspace from 'components/ManageWorkspace/DeleteWorkspace';
import DeleteWorkspaceFolder from './DeleteWorkspaceFolder';
import CreateWorkspace from 'components/WorkspaceSidebar/CreateWorkspace';
import EnvironmentSelector from 'components/Environments/EnvironmentSelector';
import ToolHint from 'components/ToolHint';
import JsSandboxMode from 'components/SecuritySettings/JsSandboxMode';
import ActionIcon from 'ui/ActionIcon';
import { getRevealInFolderLabel } from 'utils/common/platform';
import { openDevtoolsAndSwitchToTerminal } from 'utils/terminal';
import classNames from 'classnames';
import StyledWrapper from './StyledWrapper';
import { useTheme } from 'providers/Theme';
import { useIsMockServerEnabled } from 'utils/mock-server/is-enabled';
import CreateMockServerModal from 'components/MockServer/CreateMockServerModal';
import { getMockServerInstances, openMockServerDashboard } from 'utils/mock-server/mock-server-instances';

const readDismissedCollections = () => {
  try {
    const raw = localStorage.getItem('bruno.migrateToYmlPill.dismissed');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const CollectionHeader = ({ collection, isScratchCollection }) => {
  const dispatch = useDispatch();
  const activeWorkspaceUid = useSelector((state) => state.workspaces.activeWorkspaceUid);
  const activeTabUid = useSelector(selectActiveTabUid);
  const focusedTab = useSelector(selectActiveTab);
  const preferences = useSelector((state) => state.app.preferences);
  const isAiEnabled = get(preferences, 'ai.enabled', false);
  const isAiSidebarOpen = useSelector((state) => state.chat.isOpen);
  const isVariablesSidebarOpen = useSelector((state) => state.app.isVariablesSidebarOpen);

  // Get the current active workspace
  const currentWorkspace = useSelector(selectActiveWorkspace);

  const collectionsWithOpenTabs = useSelector(selectCollectionsWithOpenTabs);

  // Per-collection tab counts (switcher badges) and first open tab (focused
  // when switching to that collection).
  const tabCountsByCollection = useSelector(selectTabCountsByCollection);
  const firstTabUidByCollection = useSelector(selectFirstTabUidByCollection);

  const isMockServerEnabled = useIsMockServerEnabled();
  const mockServerInstances = useSelector((state) => getMockServerInstances(state, activeWorkspaceUid));

  // Active request (used by the Request / App / File view-mode toggle)
  const activeItem = focusedTab && collection
    ? (findItemInCollection(collection, activeTabUid)
      || (focusedTab.pathname ? findItemInCollectionByPathname(collection, focusedTab.pathname) : null))
    : null;
  const isHttpRequestActive = activeItem?.type === 'http-request';
  const activeItemSource = activeItem ? activeItem.draft || activeItem : null;
  // The "Enable App" request setting (persisted as app.enabled) gates the whole
  // Request/App/File mode toggle.
  const appAvailable = isHttpRequestActive && get(activeItemSource, 'app.enabled', false) === true;
  const appEnabled = appAvailable && focusedTab?.appPreview !== false;

  const handleToggleAppMode = (enabled) => {
    if (isHttpRequestActive) {
      dispatch(setTabAppPreview({ uid: focusedTab.uid, appPreview: enabled }));
    }
  };

  // Workspace rename state
  const [isRenamingWorkspace, setIsRenamingWorkspace] = useState(false);
  const [workspaceNameInput, setWorkspaceNameInput] = useState('');
  const [workspaceNameError, setWorkspaceNameError] = useState('');
  const [removeWorkspaceModalOpen, setRemoveWorkspaceModalOpen] = useState(false);
  const [workspaceToDelete, setWorkspaceToDelete] = useState(null);
  const [createWorkspaceModalOpen, setCreateWorkspaceModalOpen] = useState(false);
  const [showCreateMockServerModal, setShowCreateMockServerModal] = useState(false);

  const [migratePillDismissed, setMigratePillDismissed] = useState(true);
  useEffect(() => {
    if (!collection?.pathname) return;
    const dismissed = readDismissedCollections();
    setMigratePillDismissed(dismissed.includes(collection.pathname));
  }, [collection?.pathname]);

  const dismissMigratePill = (e) => {
    e?.stopPropagation();
    if (!collection?.pathname) return;
    const dismissed = readDismissedCollections();
    if (!dismissed.includes(collection.pathname)) {
      dismissed.push(collection.pathname);
      try {
        localStorage.setItem('bruno.migrateToYmlPill.dismissed', JSON.stringify(dismissed));
      } catch { }
    }
    setMigratePillDismissed(true);
  };

  const openMigrateToYmlModal = () => {
    dispatch(
      showMigrateToYmlModal({
        collectionUid: collection.uid,
        collectionPathname: collection.pathname,
        collectionName: collection.name
      })
    );
  };

  const switcherRef = useRef();
  const workspaceNameInputRef = useRef(null);
  const workspaceRenameContainerRef = useRef(null);
  const openingAdvancedRef = useRef(false);
  const clickedOutsideRef = useRef(false);
  const handleSaveRef = useRef(null);
  const tempWorkspaceUidRef = useRef(null);
  const isSavingRef = useRef(false);

  const onSwitcherCreate = (ref) => (switcherRef.current = ref);

  // Auto-enter rename mode when workspace is newly created
  useEffect(() => {
    if (isScratchCollection && currentWorkspace?.isNewlyCreated) {
      dispatch(updateWorkspace({ uid: currentWorkspace.uid, isNewlyCreated: false }));
      setIsRenamingWorkspace(true);
      setWorkspaceNameInput(currentWorkspace.name || '');
      setWorkspaceNameError('');
    }
  }, [isScratchCollection, currentWorkspace?.isNewlyCreated, currentWorkspace?.uid, currentWorkspace?.name, dispatch]);

  const handleCancelWorkspaceRename = useCallback(() => {
    if (openingAdvancedRef.current) return;
    if (currentWorkspace?.isCreating) {
      dispatch(cancelWorkspaceCreation(currentWorkspace.uid));
      return;
    }
    setIsRenamingWorkspace(false);
    setWorkspaceNameInput('');
    setWorkspaceNameError('');
  }, [currentWorkspace?.isCreating, currentWorkspace?.uid, dispatch]);

  useEffect(() => {
    if (!isRenamingWorkspace) return;

    const handleClickOutside = (event) => {
      if (workspaceRenameContainerRef.current && !workspaceRenameContainerRef.current.contains(event.target)) {
        if (currentWorkspace?.isCreating) {
          clickedOutsideRef.current = true;
          handleSaveRef.current?.();
        } else {
          handleCancelWorkspaceRename();
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    const timer = setTimeout(() => {
      workspaceNameInputRef.current?.focus();
      workspaceNameInputRef.current?.select();
    }, 50);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      clearTimeout(timer);
    };
  }, [isRenamingWorkspace, handleCancelWorkspaceRename, currentWorkspace?.isCreating]);

  const collectionUpdates = useSelector((state) => state.openapiSync?.collectionUpdates || {});
  const { theme } = useTheme();
  const loadTestStatus = useSelector(selectLoadTest(collection?.uid))?.status;

  if (!collection) {
    return null;
  }

  const hasOpenApiSyncConfigured = collection?.brunoConfig?.openapi?.[0]?.sourceUrl;
  const hasOpenApiUpdates = hasOpenApiSyncConfigured && collectionUpdates[collection.uid]?.hasUpdates;
  const hasOpenApiError = hasOpenApiSyncConfigured && collectionUpdates[collection.uid]?.error;

  // Count tabs for the current collection
  const tabCount = tabCountsByCollection[collection.uid] || 0;

  // Get tab count for a given collection uid
  const getTabCount = (collectionUid) => tabCountsByCollection[collectionUid] || 0;

  // Get tab count for workspace (scratch collection)
  const workspaceTabCount = currentWorkspace?.scratchCollectionUid
    ? getTabCount(currentWorkspace.scratchCollectionUid)
    : 0;

  // Display name and icon based on context
  const displayName = isScratchCollection
    ? (currentWorkspace?.name || 'Untitled Workspace')
    : (collection.name || 'Untitled Collection');

  const DisplayIcon = isScratchCollection ? IconCategory : IconBox;

  // Switcher handlers
  const handleSwitchToWorkspace = () => {
    switcherRef.current?.hide();
    const scratchCollectionUid = currentWorkspace.scratchCollectionUid;
    if (!scratchCollectionUid) return;
    const existingTabUid = firstTabUidByCollection[scratchCollectionUid];
    dispatch(existingTabUid
      ? focusTab({ uid: existingTabUid })
      : addTab(getWorkspaceTab(scratchCollectionUid, 'workspaceOverview')));
  };

  const handleSwitchToCollection = (targetCollection) => {
    switcherRef.current?.hide();
    if (!targetCollection?.uid) return;

    const existingTabUid = firstTabUidByCollection[targetCollection.uid];
    if (existingTabUid) {
      dispatch(focusTab({ uid: existingTabUid }));
    } else {
      dispatch(
        addTab({
          uid: targetCollection.uid,
          collectionUid: targetCollection.uid,
          type: 'collection-settings'
        })
      );
    }
  };

  // Collection action handlers
  const handleRun = () => {
    dispatch(
      addTab({
        uid: uuid(),
        collectionUid: collection.uid,
        type: 'collection-runner'
      })
    );
  };

  const isLoadTestRunning = loadTestStatus === 'starting' || loadTestStatus === 'running' || loadTestStatus === 'stopping';

  const handleLoadTest = () => {
    dispatch(
      addTab({
        uid: uuid(),
        collectionUid: collection.uid,
        type: 'collection-load-test'
      })
    );
  };

  const viewCollectionSettings = () => {
    dispatch(
      addTab({
        uid: collection.uid,
        collectionUid: collection.uid,
        type: 'collection-settings'
      })
    );
  };

  const viewOpenApiSync = () => {
    dispatch(addTab({
      uid: uuid(),
      collectionUid: collection.uid,
      type: 'openapi-sync'
    }));
  };

  const viewMockServer = () => {
    const existingInstance = mockServerInstances.find((instance) => (
      instance.sourceType === 'collection' && instance.collectionUid === collection.uid
    ));

    if (existingInstance) {
      dispatch(openMockServerDashboard(existingInstance));
      return;
    }

    setShowCreateMockServerModal(true);
  };

  const handleFileModeClick = () => {
    dispatch(
      toggleCollectionFileMode({
        collectionUid: collection.uid
      })
    );
  };

  // Build overflow menu items for the "..." dropdown
  const overflowMenuItems = [
    // File mode is exposed via the Request/App/File view-mode toggle when the active
    // request has apps enabled; keep it in the overflow as a fallback everywhere else.
    ...(!appAvailable
      ? [{ id: 'file-mode', label: collection.fileMode ? 'Switch to Code Mode' : 'Switch to File Mode', leftSection: collection.fileMode ? IconFileOff : IconFileCode, onClick: handleFileModeClick }]
      : []),
    ...(!hasOpenApiSyncConfigured
      ? [{ id: 'openapi-sync', label: 'OpenAPI', leftSection: OpenAPISyncIcon, onClick: viewOpenApiSync }]
      : []),
    ...(isMockServerEnabled
      ? [{ id: 'mock-server', label: 'Mock Server', leftSection: IconServer2, onClick: viewMockServer }]
      : []),
    { id: 'collection-settings', label: 'Collection Settings', leftSection: IconSettings, onClick: viewCollectionSettings }
  ];

  // Workspace action handlers (only used when isScratchCollection is true)
  const handleRenameWorkspaceClick = () => {
    setIsRenamingWorkspace(true);
    setWorkspaceNameInput(currentWorkspace?.name || '');
    setWorkspaceNameError('');
  };

  const handleRemoveWorkspaceClick = () => {
    if (currentWorkspace?.type === 'default') {
      toast.error('Cannot remove the default workspace');
      return;
    }
    setRemoveWorkspaceModalOpen(true);
  };

  const handleShowInFolder = () => {
    const pathname = currentWorkspace?.pathname;
    if (pathname) {
      dispatch(showInFolder(pathname)).catch(() => {
        toast.error('Error opening the folder');
      });
    }
  };

  const handleExportWorkspace = () => {
    const uid = currentWorkspace?.uid;
    if (!uid) return;

    dispatch(exportWorkspaceAction(uid))
      .then((result) => {
        if (!result?.canceled) {
          toast.success('Workspace exported successfully');
        }
      })
      .catch((error) => {
        toast.error(error?.message || 'Error exporting workspace');
      });
  };

  const validateWorkspaceName = (name) => {
    const trimmed = name?.trim();
    if (!trimmed) {
      return 'Name is required';
    }
    if (trimmed.length > 255) {
      return 'Must be 255 characters or less';
    }
    return null;
  };

  const handleSaveWorkspaceRename = () => {
    const fromOutside = clickedOutsideRef.current;
    clickedOutsideRef.current = false;

    if (openingAdvancedRef.current) return;
    if (isSavingRef.current) return;

    const trimmedName = workspaceNameInput?.trim();
    if (!trimmedName) {
      if (fromOutside && currentWorkspace?.isCreating) {
        dispatch(cancelWorkspaceCreation(currentWorkspace.uid));
        return;
      }
      setWorkspaceNameError('Name is required');
      return;
    }

    const error = validateWorkspaceName(workspaceNameInput);
    if (error) {
      setWorkspaceNameError(error);
      if (fromOutside && currentWorkspace?.isCreating) {
        dispatch(cancelWorkspaceCreation(currentWorkspace.uid));
      }
      return;
    }

    const uid = currentWorkspace?.uid;
    if (!uid) return;

    isSavingRef.current = true;

    if (currentWorkspace?.isCreating) {
      dispatch(confirmWorkspaceCreation(uid, trimmedName))
        .then(() => {
          setIsRenamingWorkspace(false);
          setWorkspaceNameInput('');
          setWorkspaceNameError('');
          toast.success('Workspace created!');
        })
        .catch((err) => {
          toast.error(err?.message || 'An error occurred while creating the workspace');
        })
        .finally(() => {
          isSavingRef.current = false;
        });
    } else {
      dispatch(renameWorkspaceAction(uid, workspaceNameInput))
        .then(() => {
          toast.success('Workspace renamed!');
          setIsRenamingWorkspace(false);
          setWorkspaceNameInput('');
          setWorkspaceNameError('');
        })
        .catch((err) => {
          toast.error(err?.message || 'An error occurred while renaming the workspace');
          setWorkspaceNameError(err?.message || 'Failed to rename workspace');
        })
        .finally(() => {
          isSavingRef.current = false;
        });
    }
  };

  // Keep ref in sync so click-outside handler always has the latest save logic
  handleSaveRef.current = handleSaveWorkspaceRename;

  const handleWorkspaceNameChange = (e) => {
    setWorkspaceNameInput(e.target.value);
    if (workspaceNameError) {
      setWorkspaceNameError('');
    }
  };

  const handleWorkspaceNameKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveWorkspaceRename();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelWorkspaceRename();
    }
  };

  const handleOpenAdvancedCreate = () => {
    openingAdvancedRef.current = true;
    tempWorkspaceUidRef.current = currentWorkspace?.isCreating ? currentWorkspace.uid : null;
    setCreateWorkspaceModalOpen(true);
  };

  const handleAdvancedCreateClose = () => {
    openingAdvancedRef.current = false;
    setCreateWorkspaceModalOpen(false);
    setIsRenamingWorkspace(false);
    setWorkspaceNameInput('');
    setWorkspaceNameError('');
    const tempUid = tempWorkspaceUidRef.current;
    tempWorkspaceUidRef.current = null;
    // Clean up the temp workspace (cancelWorkspaceCreation only switches to default
    // if the temp workspace was still active, so this is safe after modal success too)
    if (tempUid) {
      dispatch(cancelWorkspaceCreation(tempUid));
    }
  };

  // Check if workspace actions should be shown
  const showWorkspaceActions = isScratchCollection
    && currentWorkspace
    && currentWorkspace.type !== 'default'
    && !isRenamingWorkspace;

  const workspaceMenuItems = [
    {
      id: 'overview',
      label: 'Workspace Overview',
      leftSection: IconHome,
      onClick: () => dispatch(addTab(getWorkspaceTab(collection.uid, 'workspaceOverview')))
    },
    { id: 'rename', label: 'Rename', leftSection: IconEdit, onClick: handleRenameWorkspaceClick },
    { id: 'reveal', label: getRevealInFolderLabel(), leftSection: IconFolder, onClick: handleShowInFolder },
    {
      id: 'terminal',
      label: 'Open in Terminal',
      leftSection: IconTerminal2,
      onClick: () => openDevtoolsAndSwitchToTerminal(dispatch, currentWorkspace.pathname)
    },
    { id: 'export', label: 'Export', leftSection: IconUpload, onClick: handleExportWorkspace },
    { id: 'remove', label: 'Remove', leftSection: IconX, onClick: handleRemoveWorkspaceClick },
    { id: 'delete', label: 'Delete', leftSection: IconTrash, className: 'delete-item', onClick: () => setWorkspaceToDelete(currentWorkspace) }
  ];

  const handleDisplayIconClick = (e) => {
    dispatch(addTab(isScratchCollection
      ? getWorkspaceTab(collection.uid, 'workspaceOverview')
      : { uid: collection.uid, collectionUid: collection.uid, type: 'collection-settings' }));
  };

  return (
    <StyledWrapper data-testid="collection-header">
      {removeWorkspaceModalOpen && currentWorkspace?.uid && (
        <RemoveWorkspace
          workspace={currentWorkspace}
          onClose={() => setRemoveWorkspaceModalOpen(false)}
        />
      )}

      {workspaceToDelete && (
        <DeleteWorkspaceFolder workspace={workspaceToDelete} onClose={() => setWorkspaceToDelete(null)} />
      )}

      {createWorkspaceModalOpen && (
        <CreateWorkspace onClose={handleAdvancedCreateClose} />
      )}

      {showCreateMockServerModal && (
        <CreateMockServerModal
          defaultCollectionUid={collection.uid}
          onClose={() => setShowCreateMockServerModal(false)}
        />
      )}

      <div className="flex items-center justify-between gap-2 py-2 px-4">
        {/* Left side: Switcher dropdown or rename input */}
        <div className="collection-switcher">
          {isRenamingWorkspace ? (
            <div className="workspace-rename-container" ref={workspaceRenameContainerRef}>
              <DisplayIcon size={18} strokeWidth={1.5} className="cursor-pointer display-icon" />
              <div className="workspace-input-wrapper">
                <input
                  ref={workspaceNameInputRef}
                  type="text"
                  className="workspace-name-input"
                  data-testid="workspace-inline-name-input"
                  value={workspaceNameInput}
                  onChange={handleWorkspaceNameChange}
                  onKeyDown={handleWorkspaceNameKeyDown}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck="false"
                />
                {currentWorkspace?.isCreating && (
                  <button
                    className="cog-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleOpenAdvancedCreate}
                    title="Advanced options"
                  >
                    <IconSettings size={13} strokeWidth={1.5} />
                  </button>
                )}
              </div>
              <div className="inline-actions">
                <button
                  className="inline-action-btn save"
                  onClick={handleSaveWorkspaceRename}
                  onMouseDown={(e) => e.preventDefault()}
                  title={currentWorkspace?.isCreating ? 'Create' : 'Save'}
                >
                  <IconCheck size={14} strokeWidth={2} />
                </button>
                <button
                  className="inline-action-btn cancel"
                  onClick={handleCancelWorkspaceRename}
                  onMouseDown={(e) => e.preventDefault()}
                  title="Cancel"
                >
                  <IconX size={14} strokeWidth={2} />
                </button>
              </div>
              {workspaceNameError && (
                <span className="workspace-error">{workspaceNameError}</span>
              )}
            </div>
          ) : (
            <div className="flex flex-row justify-center items-center gap-x-1">
              <DisplayIcon size={18} strokeWidth={1.5} className="cursor-pointer display-icon" onClick={handleDisplayIconClick} />
              <Dropdown
                placement="bottom-start"
                onCreate={onSwitcherCreate}
                appendTo={() => document.body}
                icon={(
                  <button className="switcher-trigger">
                    <span data-testid="workspace-switcher-name" className={classNames('switcher-name', { 'scratch-collection': isScratchCollection })}>{displayName}</span>
                    <IconChevronDown size={14} strokeWidth={1.5} className="chevron" />
                  </button>
                )}
              >
                <div className="max-w-124 overflow-hidden">
                  {currentWorkspace && (
                    <>
                      <div className="label-item">Workspace</div>
                      <div
                        className={classNames('dropdown-item', {
                          'dropdown-item-active': isScratchCollection
                        })}
                        onClick={handleSwitchToWorkspace}
                      >
                        <div className="dropdown-icon">
                          <IconCategory size={16} strokeWidth={1.5} />
                        </div>
                        <span className="dropdown-label collection-header-dropdown-label">
                          {currentWorkspace.name || 'Untitled Workspace'}
                        </span>
                        {workspaceTabCount > 0 && (
                          <span className="dropdown-tab-count">{workspaceTabCount}</span>
                        )}
                      </div>
                    </>
                  )}

                  {collectionsWithOpenTabs.length > 0 && (
                    <>
                      <div className="dropdown-separator" />
                      <div className="label-item">Collections</div>
                      {collectionsWithOpenTabs.map((col) => {
                        const colTabCount = getTabCount(col.uid);
                        return (
                          <div
                            key={col.uid}
                            className={classNames('dropdown-item', {
                              'dropdown-item-active': !isScratchCollection && collection.uid === col.uid
                            })}
                            onClick={() => handleSwitchToCollection(col)}
                          >
                            <div className="dropdown-icon">
                              <IconBox size={16} strokeWidth={1.5} />
                            </div>
                            <span className="dropdown-label collection-header-dropdown-label">{col.name || 'Untitled Collection'}</span>
                            {colTabCount > 0 && (
                              <span className="dropdown-tab-count">{colTabCount}</span>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              </Dropdown>
            </div>
          )}
        </div>

        <div className="header-actions flex gap-1.5 items-center" data-testid="collection-header-actions">
          {!isScratchCollection && (
            <>
              {appAvailable && (
                <div className="mode-toggle" data-testid="view-mode-toggle">
                  <ToolHint text="Request" toolhintId="ViewModeRequestToolhintId" place="bottom">
                    <button
                      type="button"
                      data-testid="view-mode-request"
                      aria-label="Request view"
                      className={`mode-btn ${!appEnabled && !collection.fileMode ? 'active' : ''}`}
                      onClick={() => {
                        if (collection.fileMode) handleFileModeClick();
                        if (appEnabled) handleToggleAppMode(false);
                      }}
                    >
                      <IconCode size={16} strokeWidth={1.5} />
                    </button>
                  </ToolHint>
                  <ToolHint text="App" toolhintId="ViewModeAppToolhintId" place="bottom">
                    <button
                      type="button"
                      data-testid="view-mode-app"
                      aria-label="App view"
                      className={`mode-btn ${appEnabled && !collection.fileMode ? 'active' : ''}`}
                      onClick={() => {
                        if (collection.fileMode) handleFileModeClick();
                        if (!appEnabled) handleToggleAppMode(true);
                      }}
                    >
                      <IconAppWindow size={16} strokeWidth={1.5} />
                    </button>
                  </ToolHint>
                  <ToolHint text="File" toolhintId="ViewModeFileToolhintId" place="bottom">
                    <button
                      type="button"
                      data-testid="view-mode-file"
                      aria-label="File view"
                      className={`mode-btn ${collection.fileMode ? 'active' : ''}`}
                      onClick={() => {
                        if (appEnabled) handleToggleAppMode(false);
                        if (!collection.fileMode) handleFileModeClick();
                      }}
                    >
                      <IconFileCode size={16} strokeWidth={1.5} />
                    </button>
                  </ToolHint>
                </div>
              )}
              <ToolHint text="Variables" toolhintId="VariablesSidebarToolhintId" place="bottom">
                <ActionIcon
                  onClick={() => dispatch(toggleVariablesSidebar())}
                  aria-label="Variables"
                  size="sm"
                  data-testid="variables-sidebar-toggle"
                  className={isVariablesSidebarOpen ? 'active' : ''}
                >
                  <IconVariable size={16} strokeWidth={1.5} />
                </ActionIcon>
              </ToolHint>
              {isAiEnabled && (
                <ToolHint text="AI Assistant" toolhintId="AiAssistantToolhintId" place="bottom">
                  <ActionIcon
                    onClick={() => dispatch(isAiSidebarOpen ? toggleAiSidebar() : showAiSidebar())}
                    aria-label="AI Assistant"
                    size="sm"
                    data-testid="ai-assistant"
                    className={isAiSidebarOpen ? 'active' : ''}
                  >
                    <IconSparkles size={16} strokeWidth={1.5} />
                  </ActionIcon>
                </ToolHint>
              )}
              {collection.format === 'bru' && !migratePillDismissed && (
                <div
                  className="migrate-yml-pill"
                  data-testid="migrate-yml-pill"
                  title="Migrate this collection to YML"
                >
                  <button
                    type="button"
                    className="pill-main"
                    onClick={openMigrateToYmlModal}
                  >
                    <IconTransform size={13} strokeWidth={1.5} />
                    <span className="pill-label">Migrate to YML</span>
                  </button>
                  <button
                    type="button"
                    className="pill-dismiss"
                    onClick={dismissMigratePill}
                    aria-label="Dismiss"
                    data-testid="migrate-yml-pill-dismiss"
                  >
                    <IconX size={12} strokeWidth={2} />
                  </button>
                </div>
              )}
              {/* OpenAPI Sync - standalone only when configured and beta enabled */}
              {hasOpenApiSyncConfigured && (
                <ToolHint
                  text={hasOpenApiError ? 'OpenAPI Error' : hasOpenApiUpdates ? 'OpenAPI Updates Available' : 'OpenAPI'}
                  toolhintId="OpenApiSyncToolhintId"
                  place="bottom"
                >
                  <ActionIcon onClick={viewOpenApiSync} aria-label="OpenAPI" size="sm" className="relative">
                    <OpenAPISyncIcon size={15} />
                    {(hasOpenApiUpdates || hasOpenApiError) && (
                      <span className="absolute top-0 right-0 w-1.5 h-1.5 rounded-full" style={{ backgroundColor: hasOpenApiError ? theme.status.danger.text : theme.status.warning.text }} />
                    )}
                  </ActionIcon>
                </ToolHint>
              )}
              {/* Runner - always visible */}
              <ToolHint text="Runner" toolhintId="RunnerToolhintId" place="bottom">
                <ActionIcon onClick={handleRun} aria-label="Runner" size="sm" data-testid="runner">
                  <IconRun size={16} strokeWidth={1.5} />
                </ActionIcon>
              </ToolHint>
              <ToolHint text={isLoadTestRunning ? 'Load Test (running)' : 'Load Test (beta)'} toolhintId="LoadTestToolhintId" place="bottom">
                <ActionIcon onClick={handleLoadTest} aria-label="Load Test" size="sm" className="relative" data-testid="load-test-open">
                  <IconGauge size={16} strokeWidth={1.5} />
                  {isLoadTestRunning && (
                    <span
                      className="absolute top-0 right-0 w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: theme.status.success.text }}
                      data-testid="load-test-running-indicator"
                    />
                  )}
                </ActionIcon>
              </ToolHint>
              {/* JS Sandbox Mode - always visible */}
              <JsSandboxMode collection={collection} />
              {/* Overflow menu */}
              <MenuDropdown items={overflowMenuItems} placement="bottom-end" data-testid="more-actions">
                <ActionIcon label="More actions" size="sm" style={{ border: `1px solid ${theme.border.border1}`, borderRadius: theme.border.radius.base, width: 24, marginRight: 4, marginLeft: 4 }}>
                  <IconDots size={16} strokeWidth={1.5} />
                </ActionIcon>
              </MenuDropdown>
              {/* Environment Selector - always visible */}
              <span>
                <EnvironmentSelector collection={collection} />
              </span>
            </>
          )}
          {isScratchCollection && (
            <>
              {showWorkspaceActions && (
                <MenuDropdown items={workspaceMenuItems} placement="bottom-end" data-testid="workspace-actions">
                  <ActionIcon label="More actions" size="sm" data-testid="workspace-actions-trigger" style={{ border: `1px solid ${theme.border.border1}`, borderRadius: theme.border.radius.base, width: 24, marginRight: 4, marginLeft: 4 }}>
                    <IconDots size={16} strokeWidth={1.5} />
                  </ActionIcon>
                </MenuDropdown>
              )}
              <span>
                <EnvironmentSelector collection={collection} isWorkspace />
              </span>
            </>
          )}
        </div>
      </div>
    </StyledWrapper>
  );
};

export default CollectionHeader;
