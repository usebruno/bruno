import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import usePrevious from 'hooks/usePrevious';
import useOnClickOutside from 'hooks/useOnClickOutside';
import useDebounce from 'hooks/useDebounce';
import { EnvironmentSelectionProvider } from 'hooks/useEnvironmentSelection';
import EnvironmentDetails from './EnvironmentDetails';
import { IconDownload, IconUpload, IconSearch, IconPlus, IconCheck, IconX, IconFileAlert } from '@tabler/icons';
import Button from 'ui/Button';
import StyledWrapper from './StyledWrapper';
import ConfirmSwitchEnv from './ConfirmSwitchEnv';
import ImportEnvironmentModal from 'components/Environments/Common/ImportEnvironmentModal';
import CollapsibleSection from 'components/Environments/CollapsibleSection';
import DotEnvFileEditor from 'components/Environments/DotEnvFileEditor';
import DotEnvFileDetails from 'components/Environments/DotEnvFileDetails';
import ColorBadge from 'ui/ColorBadge';
import CopyEnvironment from '../CopyEnvironment';
import DeleteGlobalEnvironments from '../DeleteGlobalEnvironments';
import ExportEnvironmentModal from 'components/Environments/Common/ExportEnvironmentModal';
import ContextMenu from 'ui/ContextMenu';
import RowActionsMenu from 'components/Environments/Common/EnvironmentSelection/RowActionsMenu';
import useEnvironmentActions from 'components/Environments/Common/EnvironmentSelection/useEnvironmentActions';
import buildEnvironmentMenuItems from 'components/Environments/Common/EnvironmentSelection/buildEnvironmentMenuItems';
import useEnvironmentListSelection from 'components/Environments/Common/EnvironmentSelection/useEnvironmentListSelection';
import useEnvironmentShortcuts from 'components/Environments/Common/EnvironmentSelection/useEnvironmentShortcuts';
import { isEqual } from 'lodash';
import { useDispatch, useSelector } from 'react-redux';
import { usePersistedState } from 'hooks/usePersistedState';
import { useResizablePanel } from 'hooks/useResizablePanel';
import { useTrackScroll } from 'hooks/useTrackScroll';
import { addGlobalEnvironment, renameGlobalEnvironment, selectGlobalEnvironment, setGlobalEnvironmentDraft, clearGlobalEnvironmentDraft } from 'providers/ReduxStore/slices/global-environments';
import {
  saveWorkspaceDotEnvVariables,
  saveWorkspaceDotEnvRaw,
  createWorkspaceDotEnvFile,
  deleteWorkspaceDotEnvFile
} from 'providers/ReduxStore/slices/workspaces/actions';
import { setEnvVarSearchQuery, setEnvVarSearchExpanded } from 'providers/ReduxStore/slices/app';
import { validateName, validateNameError } from 'utils/common/regex';
import toast from 'react-hot-toast';
import classnames from 'classnames';

const EMPTY_ARRAY = [];

const EnvironmentList = ({
  environments,
  activeEnvironmentUid,
  selectedEnvironment,
  setSelectedEnvironment,
  isModified,
  setIsModified,
  collection,
  workspace,
  setShowExportModal
}) => {
  const dispatch = useDispatch();
  const globalEnvs = useSelector((state) => state?.globalEnvironments?.globalEnvironments);
  const activeTabUid = useSelector((state) => state.tabs.activeTabUid);
  const activeEnvTab = useSelector((state) => state.tabs.tabs.find((t) => t.uid === activeTabUid)?.tabState?.environment?.tab) || 'variables';
  const envSearchQuery = useSelector((state) => state.app.envVarSearch?.global?.[activeEnvTab]?.query ?? '');
  const isEnvSearchExpanded = useSelector((state) => state.app.envVarSearch?.global?.[activeEnvTab]?.expanded ?? false);
  const setEnvSearchQuery = (q) => dispatch(setEnvVarSearchQuery({ context: 'global', tab: activeEnvTab, query: q }));
  const setIsEnvSearchExpanded = (v) => dispatch(setEnvVarSearchExpanded({ context: 'global', tab: activeEnvTab, expanded: v }));

  const [openImportModal, setOpenImportModal] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [createRowError, setCreateRowError] = useState('');
  const envListSearchInputRef = useRef(null);

  // Scroll persistence for the environments list — key follows the standard
  // `persisted::<activeTabUid>::<key>` format so clearPersistedScope works.
  const envListRef = useRef(null);
  const [envListScroll, setEnvListScroll] = usePersistedState({
    key: `persisted::${activeTabUid}::workspace-envs-scroll-${workspace?.uid ?? 'global'}`,
    default: 0
  });
  useTrackScroll({ ref: envListRef, onChange: setEnvListScroll, initialValue: envListScroll });
  const [savedSidebarWidth, setSavedSidebarWidth] = usePersistedState({
    key: `persisted::${activeTabUid}::workspace-envs-sidebar-width-${workspace?.uid ?? 'global'}`,
    default: 240
  });

  const {
    width: sidebarWidth,
    handleDragStart: handleSidebarDragStart,
    handleKeyDown: handleSidebarKeyDown
  } = useResizablePanel({
    initialWidth: savedSidebarWidth,
    minWidth: 180,
    maxWidth: 480,
    direction: 'left',
    onResizeEnd: setSavedSidebarWidth,
    syncInitialWidth: true
  });
  const [isCreatingInline, setIsCreatingInline] = useState(false);
  const [renamingEnvUid, setRenamingEnvUid] = useState(null);
  const [newEnvName, setNewEnvName] = useState('');
  const [envNameError, setEnvNameError] = useState('');
  const inputRef = useRef(null);
  const renameContainerRef = useRef(null);
  const createContainerRef = useRef(null);

  const [switchEnvConfirmClose, setSwitchEnvConfirmClose] = useState(false);
  const [originalEnvironmentVariables, setOriginalEnvironmentVariables] = useState([]);
  const [environmentsExpanded, setEnvironmentsExpanded] = useState(true);
  const [dotEnvExpanded, setDotEnvExpanded] = useState(false);
  const [activeView, setActiveView] = useState('environment');
  const [isDotEnvModified, setIsDotEnvModified] = useState(false);
  const [dotEnvViewMode, setDotEnvViewMode] = useState('table');
  const [selectedDotEnvFile, setSelectedDotEnvFile] = useState(null);
  const [isCreatingDotEnvInline, setIsCreatingDotEnvInline] = useState(false);
  const [newDotEnvName, setNewDotEnvName] = useState('.env');
  const [dotEnvNameError, setDotEnvNameError] = useState('');
  const dotEnvInputRef = useRef(null);
  const dotEnvCreateContainerRef = useRef(null);

  const debouncedEnvSearchQuery = useDebounce(envSearchQuery, 300);
  const envSearchInputRef = useRef(null);

  const dotEnvFiles = useSelector((state) => {
    const ws = state.workspaces.workspaces.find((w) => w.uid === workspace?.uid);
    return ws?.dotEnvFiles || EMPTY_ARRAY;
  });

  const envUids = environments ? environments.map((env) => env.uid) : [];
  const prevEnvUids = usePrevious(envUids);

  const globalEnvironmentDraftUid = useSelector((state) => state.globalEnvironments.globalEnvironmentDraft?.environmentUid);

  const handleDotEnvModifiedChange = useCallback((modified) => {
    setIsDotEnvModified(modified);
    if (modified) {
      dispatch(setGlobalEnvironmentDraft({
        environmentUid: `dotenv:${selectedDotEnvFile}`,
        variables: []
      }));
    } else if (globalEnvironmentDraftUid?.startsWith('dotenv:')) {
      dispatch(clearGlobalEnvironmentDraft());
    }
  }, [dispatch, selectedDotEnvFile, globalEnvironmentDraftUid]);

  useEffect(() => {
    if (dotEnvFiles.length === 0) {
      setSelectedDotEnvFile(null);
      handleDotEnvModifiedChange(false);
      return;
    }

    const fileExists = dotEnvFiles.some((f) => f.filename === selectedDotEnvFile);
    if (!selectedDotEnvFile || !fileExists) {
      setSelectedDotEnvFile(dotEnvFiles[0].filename);
    }
  }, [dotEnvFiles]);

  useEffect(() => {
    if (!environments?.length) {
      setSelectedEnvironment(null);
      setOriginalEnvironmentVariables([]);
      return;
    }

    if (selectedEnvironment) {
      let _selectedEnvironment = environments?.find((env) => env?.uid === selectedEnvironment?.uid);

      if (!_selectedEnvironment) {
        _selectedEnvironment = environments?.find((env) => env?.name === selectedEnvironment?.name);
      }

      if (!_selectedEnvironment) {
        _selectedEnvironment = environments?.find((env) => env.uid === activeEnvironmentUid) || environments?.[0];
      }

      const hasSelectedEnvironmentChanged = !isEqual(selectedEnvironment, _selectedEnvironment);
      if (hasSelectedEnvironmentChanged || selectedEnvironment.uid !== _selectedEnvironment?.uid) {
        setSelectedEnvironment(_selectedEnvironment);
      }
      setOriginalEnvironmentVariables(_selectedEnvironment?.variables || []);
      return;
    }

    const environment = environments?.find((env) => env.uid === activeEnvironmentUid) || environments?.[0];

    setSelectedEnvironment(environment);
    setOriginalEnvironmentVariables(environment?.variables || []);
  }, [environments, activeEnvironmentUid, selectedEnvironment]);

  useEffect(() => {
    if (prevEnvUids && prevEnvUids.length && envUids.length > prevEnvUids.length) {
      const newEnv = environments.find((env) => !prevEnvUids.includes(env.uid));
      if (newEnv) {
        setSelectedEnvironment(newEnv);
      }
    }

    if (prevEnvUids && prevEnvUids.length && envUids.length < prevEnvUids.length) {
      setSelectedEnvironment(environments && environments.length ? environments[0] : null);
    }
  }, [envUids, environments, prevEnvUids]);

  const handleEnvironmentClick = (env) => {
    if (activeView === 'dotenv' && isDotEnvModified) {
      setSwitchEnvConfirmClose(true);
      return;
    }
    if (!isModified) {
      setSelectedEnvironment(env);
      setActiveView('environment');
      setEnvironmentsExpanded(true);
    } else {
      setSwitchEnvConfirmClose(true);
    }
  };

  const handleDotEnvClick = (filename) => {
    if (isModified) {
      setSwitchEnvConfirmClose(true);
      return;
    }
    if (activeView === 'dotenv' && isDotEnvModified && selectedDotEnvFile !== filename) {
      setSwitchEnvConfirmClose(true);
      return;
    }
    setSelectedDotEnvFile(filename);
    setActiveView('dotenv');
    setDotEnvExpanded(true);
  };

  const handleEnvironmentDoubleClick = (env) => {
    setRenamingEnvUid(env.uid);
    setNewEnvName(env.name);
    setEnvNameError('');
    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 50);
  };

  const handleActivateEnvironment = useCallback((e, env) => {
    e.stopPropagation();
    dispatch(selectGlobalEnvironment({ environmentUid: env.uid }))
      .then(() => {
        toast.success(`Environment "${env.name}" activated`);
      })
      .catch(() => {
        toast.error('Failed to activate environment');
      });
  }, [dispatch]);

  const validateEnvironmentName = (name, excludeUid = null) => {
    if (!name || name.trim() === '') {
      return 'Name is required';
    }

    if (!validateName(name)) {
      return validateNameError(name);
    }

    const trimmedName = name.toLowerCase().trim();
    const isDuplicate = globalEnvs?.some(
      (env) => env?.uid !== excludeUid && env?.name?.toLowerCase().trim() === trimmedName
    );
    if (isDuplicate) {
      return 'Environment already exists';
    }

    return null;
  };

  const handleCreateEnvClick = () => {
    if (!isModified && !isDotEnvModified) {
      setIsCreatingInline(true);
      setNewEnvName('');
      setEnvNameError('');
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    } else {
      setSwitchEnvConfirmClose(true);
    }
  };

  const handleCancelCreate = useCallback(() => {
    setIsCreatingInline(false);
    setNewEnvName('');
    setEnvNameError('');
  }, []);

  useOnClickOutside(createContainerRef, handleCancelCreate, isCreatingInline);

  const createEnvironment = (name) => {
    return dispatch(addGlobalEnvironment({ name }))
      .then(() => {
        toast.success('Environment created!');
        return true;
      })
      .catch(() => {
        toast.error('An error occurred while creating the environment');
        return false;
      });
  };

  const handleSaveNewEnv = () => {
    const error = validateEnvironmentName(newEnvName);
    if (error) {
      setEnvNameError(error);
      return;
    }

    createEnvironment(newEnvName).then((created) => {
      if (created) {
        setIsCreatingInline(false);
        setNewEnvName('');
        setEnvNameError('');
      }
    });
  };

  const handleEnvNameChange = (e) => {
    const value = e.target.value;
    setNewEnvName(value);

    if (envNameError) {
      setEnvNameError('');
    }
  };

  const handleEnvNameKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (renamingEnvUid) {
        handleSaveRename();
      } else {
        handleSaveNewEnv();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (renamingEnvUid) {
        handleCancelRename();
      } else {
        handleCancelCreate();
      }
    }
  };

  const handleSaveRename = () => {
    const renamingEnv = environments?.find((env) => env.uid === renamingEnvUid);
    if (renamingEnv && newEnvName.trim() === renamingEnv.name) {
      setRenamingEnvUid(null);
      setNewEnvName('');
      setEnvNameError('');
      return;
    }

    const error = validateEnvironmentName(newEnvName, renamingEnvUid);
    if (error) {
      setEnvNameError(error);
      return;
    }

    dispatch(renameGlobalEnvironment({ name: newEnvName, environmentUid: renamingEnvUid }))
      .then(() => {
        toast.success('Environment renamed!');
        setRenamingEnvUid(null);
        setNewEnvName('');
        setEnvNameError('');
      })
      .catch(() => {
        toast.error('An error occurred while renaming the environment');
      });
  };

  const handleCancelRename = useCallback(() => {
    setRenamingEnvUid(null);
    setNewEnvName('');
    setEnvNameError('');
  }, []);

  useOnClickOutside(renameContainerRef, handleSaveRename, !!renamingEnvUid);

  const handleImportClick = () => {
    if (!isModified && !isDotEnvModified) {
      setOpenImportModal(true);
    } else {
      setSwitchEnvConfirmClose(true);
    }
  };

  const handleExportClick = () => {
    if (setShowExportModal) {
      setShowExportModal(true);
    }
  };

  const handleConfirmSwitch = (saveChanges) => {
    if (!saveChanges) {
      setSwitchEnvConfirmClose(false);
    }
  };

  const handleSaveDotEnv = (variables) => {
    if (!selectedDotEnvFile) return Promise.reject(new Error('No file selected'));
    return dispatch(saveWorkspaceDotEnvVariables(workspace.uid, variables, selectedDotEnvFile));
  };

  const handleSaveDotEnvRaw = (content) => {
    if (!selectedDotEnvFile) return Promise.reject(new Error('No file selected'));
    return dispatch(saveWorkspaceDotEnvRaw(workspace.uid, content, selectedDotEnvFile));
  };

  const handleCreateDotEnvInlineClick = () => {
    if (isModified || isDotEnvModified) {
      setSwitchEnvConfirmClose(true);
      return;
    }
    setIsCreatingDotEnvInline(true);
    setNewDotEnvName('.env');
    setDotEnvNameError('');
    setTimeout(() => {
      dotEnvInputRef.current?.focus();
      const input = dotEnvInputRef.current;
      if (input) {
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }, 50);
  };

  const handleCancelDotEnvCreate = useCallback(() => {
    setIsCreatingDotEnvInline(false);
    setNewDotEnvName('.env');
    setDotEnvNameError('');
  }, []);

  useOnClickOutside(dotEnvCreateContainerRef, handleCancelDotEnvCreate, isCreatingDotEnvInline);

  const validateDotEnvName = (name) => {
    if (!name || name.trim() === '') {
      return 'Name is required';
    }

    if (!name.startsWith('.env')) {
      return 'File name must start with .env';
    }

    const validPattern = /^\.env[a-zA-Z0-9._-]*$/;
    if (!validPattern.test(name)) {
      return 'Invalid file name';
    }

    const exists = dotEnvFiles.some((f) => f.filename === name);
    if (exists) {
      return 'File already exists';
    }

    return null;
  };

  const handleSaveNewDotEnv = () => {
    const error = validateDotEnvName(newDotEnvName);
    if (error) {
      setDotEnvNameError(error);
      return;
    }

    dispatch(createWorkspaceDotEnvFile(workspace.uid, newDotEnvName))
      .then(() => {
        toast.success(`${newDotEnvName} file created!`);
        setIsCreatingDotEnvInline(false);
        setNewDotEnvName('.env');
        setDotEnvNameError('');
        setSelectedDotEnvFile(newDotEnvName);
        setActiveView('dotenv');
        setDotEnvExpanded(true);
      })
      .catch((error) => {
        toast.error(error.message || 'Failed to create .env file');
      });
  };

  const handleDotEnvNameChange = (e) => {
    const value = e.target.value;
    if (!value.startsWith('.env')) {
      setNewDotEnvName('.env');
    } else {
      setNewDotEnvName(value);
    }
    if (dotEnvNameError) {
      setDotEnvNameError('');
    }
  };

  const handleDotEnvNameKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveNewDotEnv();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelDotEnvCreate();
    } else if (e.key === 'Backspace') {
      const input = e.target;
      if (input.selectionStart <= 4 && input.selectionEnd <= 4) {
        e.preventDefault();
      }
    }
  };

  const handleDeleteDotEnvFile = (filename) => {
    dispatch(deleteWorkspaceDotEnvFile(workspace.uid, filename))
      .then(() => {
        toast.success(`${filename} file deleted!`);
        handleDotEnvModifiedChange(false);
        if (selectedDotEnvFile === filename) {
          const remainingFiles = dotEnvFiles.filter((f) => f.filename !== filename);
          if (remainingFiles.length > 0) {
            setSelectedDotEnvFile(remainingFiles[0].filename);
          } else {
            setActiveView('environment');
            if (environments?.length) {
              const env = environments.find((e) => e.uid === activeEnvironmentUid) || environments[0];
              setSelectedEnvironment(env);
            }
          }
        }
      })
      .catch((error) => {
        toast.error(error.message || 'Failed to delete .env file');
      });
  };

  const handleDotEnvViewModeChange = (mode) => {
    setDotEnvViewMode(mode);
  };

  const activeEnvUid = activeView === 'environment' ? selectedEnvironment?.uid : undefined;

  const trimmedSearchText = searchText.trim();

  const filteredEnvironments = useMemo(
    () => environments?.filter((env) => env.name.toLowerCase().includes(trimmedSearchText.toLowerCase())) || [],
    [environments, trimmedSearchText]
  );

  const showCreateRow = trimmedSearchText !== '' && filteredEnvironments.length === 0 && !isCreatingInline;

  const handleSearchChange = (value) => {
    setSearchText(value);
    setCreateRowError('');
  };

  const handleCreateRowClick = () => {
    const error = validateEnvironmentName(trimmedSearchText);
    if (error) {
      setCreateRowError(error);
      return;
    }
    if (isModified || isDotEnvModified) {
      setSwitchEnvConfirmClose(true);
      return;
    }
    createEnvironment(trimmedSearchText).then((created) => {
      if (created) handleSearchChange('');
    });
  };

  const selection = useEnvironmentListSelection({
    filteredEnvironments,
    activeEnvUid,
    onOpenEnvironment: handleEnvironmentClick
  });

  const scopeRef = useRef(null);

  // With nothing selected, the Delete shortcut acts on the open environment, as long as the search isn't hiding it.
  const openEnvUid = filteredEnvironments.some((env) => env.uid === activeEnvUid) ? activeEnvUid : undefined;

  const actions = useEnvironmentActions({
    scopeRef,
    environments,
    selectedEnvUids: selection.selectedEnvUids,
    fallbackEnvUid: openEnvUid,
    onRenameEnvironment: handleEnvironmentDoubleClick,
    onClearSelection: selection.clearSelection
  });

  const { closeMenu } = actions;
  const { selectAllEnvs } = selection;

  // With the context menu open, selecting all also closes it (the row menu closes itself).
  const handleSelectAllShortcut = useCallback(() => {
    closeMenu();
    selectAllEnvs();
  }, [closeMenu, selectAllEnvs]);

  useEnvironmentShortcuts({
    scopeRef,
    hasSelection: selection.hasSelection,
    canDelete: selection.hasSelection || Boolean(openEnvUid),
    isModalOpen: actions.isModalOpen || switchEnvConfirmClose,
    isMenuOpen: actions.isMenuOpen,
    onClearSelection: selection.clearSelection,
    onSelectAll: handleSelectAllShortcut,
    onDelete: actions.deleteFromShortcut
  });

  const targetCount = actions.targetEnvironments.length;
  const { isAllSelected } = selection;
  const { openExportModal, handleRenameTarget, openCopyModal, openDeleteModal } = actions;

  const contextMenuItems = useMemo(
    () =>
      buildEnvironmentMenuItems({
        selectedCount: targetCount,
        isAllSelected,
        onExport: openExportModal,
        onRename: handleRenameTarget,
        onDuplicate: openCopyModal,
        onSelectAll: selectAllEnvs,
        onDelete: openDeleteModal
      }),
    [targetCount, isAllSelected, openExportModal, handleRenameTarget, openCopyModal, selectAllEnvs, openDeleteModal]
  );

  const selectedDotEnvData = dotEnvFiles.find((f) => f.filename === selectedDotEnvFile);

  const renderContent = () => {
    if (activeView === 'dotenv' && selectedDotEnvFile && selectedDotEnvData) {
      return (
        <DotEnvFileDetails
          title={selectedDotEnvFile}
          onDelete={() => handleDeleteDotEnvFile(selectedDotEnvFile)}
          dotEnvExists={selectedDotEnvData?.exists}
          viewMode={dotEnvViewMode}
          onViewModeChange={handleDotEnvViewModeChange}
        >
          <DotEnvFileEditor
            variables={selectedDotEnvData?.variables || []}
            rawContent={selectedDotEnvData?.content}
            onSave={handleSaveDotEnv}
            onSaveRaw={handleSaveDotEnvRaw}
            isModified={isDotEnvModified}
            setIsModified={handleDotEnvModifiedChange}
            dotEnvExists={selectedDotEnvData?.exists}
            viewMode={dotEnvViewMode}
          />
        </DotEnvFileDetails>
      );
    }

    if (selectedEnvironment) {
      return (
        <EnvironmentSelectionProvider environments={environments} onSelect={handleEnvironmentClick}>
          <EnvironmentDetails
            environment={selectedEnvironment}
            setIsModified={setIsModified}
            originalEnvironmentVariables={originalEnvironmentVariables}
            collection={collection}
            searchQuery={envSearchQuery}
            setSearchQuery={setEnvSearchQuery}
            isSearchExpanded={isEnvSearchExpanded}
            setIsSearchExpanded={setIsEnvSearchExpanded}
            debouncedSearchQuery={debouncedEnvSearchQuery}
            searchInputRef={envSearchInputRef}
          />
        </EnvironmentSelectionProvider>
      );
    }

    return (
      <div className="empty-state">
        <IconFileAlert size={48} strokeWidth={1.5} />
        <div className="title">No Environments</div>
        <div className="actions">
          <Button size="sm" color="secondary" onClick={() => handleCreateEnvClick()}>
            Create Environment
          </Button>
          <Button size="sm" color="secondary" onClick={() => handleImportClick()}>
            Import Environment
          </Button>
        </div>
      </div>
    );
  };

  return (
    <StyledWrapper>
      {openImportModal && <ImportEnvironmentModal type="global" onClose={() => setOpenImportModal(false)} />}

      {actions.isExportModalOpen && (
        <ExportEnvironmentModal
          environments={environments}
          preselectedEnvironmentUids={actions.targetEnvironments.map((env) => env.uid)}
          environmentType="global"
          onClose={actions.closeExportModal}
        />
      )}

      {actions.isCopyModalOpen && actions.targetEnvironments[0] && (
        <CopyEnvironment environment={actions.targetEnvironments[0]} onClose={actions.closeCopyModal} />
      )}

      {actions.isDeleteModalOpen && (
        <DeleteGlobalEnvironments
          environments={actions.targetEnvironments}
          activeEnvironmentUid={activeEnvironmentUid}
          onClose={actions.closeDeleteModal}
        />
      )}

      <ContextMenu
        visible={actions.isContextMenuOpen}
        position={actions.menuPosition}
        items={contextMenuItems}
        onClose={actions.closeMenu}
        data-testid="env-context-menu"
      />

      <div className="environments-container">
        {switchEnvConfirmClose && (
          <div className="confirm-switch-overlay">
            <ConfirmSwitchEnv onCancel={() => handleConfirmSwitch(false)} />
          </div>
        )}

        <div className="sidebar" style={{ width: sidebarWidth, minWidth: sidebarWidth, flexShrink: 0 }}>

          <div className="sections-container">
            <CollapsibleSection
              title="Environments"
              contentRef={scopeRef}
              contentTabIndex={-1}
              contentTestId="workspace-environments-section-content"
              onContentClick={selection.handleBackgroundClick}
              expanded={environmentsExpanded}
              onToggle={() => setEnvironmentsExpanded(!environmentsExpanded)}
              actions={(
                <>
                  <button
                    type="button"
                    className="btn-action"
                    onClick={() => {
                      if (!environmentsExpanded) {
                        setEnvironmentsExpanded(true);
                      }
                      handleCreateEnvClick();
                    }}
                    title="Create environment"
                    data-testid="create-environment"
                  >
                    <IconPlus size={14} strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    className="btn-action"
                    onClick={() => {
                      if (!environmentsExpanded) {
                        setEnvironmentsExpanded(true);
                      }
                      handleImportClick();
                    }}
                    title="Import environment"
                    data-testid="import-environment-btn"
                  >
                    <IconDownload size={14} strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    className="btn-action"
                    onClick={() => {
                      if (!environmentsExpanded) {
                        setEnvironmentsExpanded(true);
                      }
                      handleExportClick();
                    }}
                    title="Export environment"
                  >
                    <IconUpload size={14} strokeWidth={1.5} />
                  </button>
                </>
              )}
            >
              <div className="env-list-search">
                <IconSearch size={13} strokeWidth={1.5} className="env-list-search-icon" />
                <input
                  ref={envListSearchInputRef}
                  type="text"
                  placeholder="Search environments..."
                  data-testid="workspace-env-search-input"
                  value={searchText}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="env-list-search-input"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck="false"
                />
                {searchText && (
                  <button className="env-list-search-clear" title="Clear search" onClick={() => handleSearchChange('')} onMouseDown={(e) => e.preventDefault()}>
                    <IconX size={13} strokeWidth={1.5} />
                  </button>
                )}
              </div>
              <div className="environments-list" ref={envListRef}>
                {filteredEnvironments.map((env) => {
                  const isEnvSelected = selection.isEnvSelected(env.uid);
                  const isEnvMultiSelected = isEnvSelected && selection.selectedEnvUids.length > 1;
                  const isEnvOpen = activeView === 'environment' && selectedEnvironment?.uid === env.uid;
                  return (
                    <div
                      key={env.uid}
                      id={env.uid}
                      data-testid="workspace-env-list-item"
                      role="option"
                      aria-selected={isEnvSelected}
                      aria-current={isEnvOpen ? 'true' : undefined}
                      className={classnames('environment-item', {
                        'active': isEnvOpen,
                        'renaming': renamingEnvUid === env.uid,
                        'activated': activeEnvironmentUid === env.uid,
                        'is-selected': isEnvSelected
                      })}
                      onClick={(e) => renamingEnvUid !== env.uid && selection.handleRowInteraction(e, env)}
                      onContextMenu={(e) => renamingEnvUid !== env.uid && actions.handleRowContextMenu(e, env)}
                      onDoubleClick={() => handleEnvironmentDoubleClick(env)}
                    >
                      {renamingEnvUid === env.uid ? (
                        <div className="rename-container" ref={renameContainerRef} onDoubleClick={(e) => e.stopPropagation()}>
                          <input
                            ref={inputRef}
                            type="text"
                            className="environment-name-input"
                            data-testid="env-rename-name-input"
                            value={newEnvName}
                            onChange={handleEnvNameChange}
                            onKeyDown={handleEnvNameKeyDown}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                            spellCheck="false"
                          />
                          <div className="inline-actions">
                            <button
                              className="inline-action-btn save"
                              onClick={handleSaveRename}
                              onMouseDown={(e) => e.preventDefault()}
                              title="Save"
                            >
                              <IconCheck size={14} strokeWidth={2} />
                            </button>
                            <button
                              className="inline-action-btn cancel"
                              onClick={handleCancelRename}
                              onMouseDown={(e) => e.preventDefault()}
                              title="Cancel"
                            >
                              <IconX size={14} strokeWidth={2} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <ColorBadge color={env.color} size={8} />
                          <span className="environment-name" data-testid="workspace-env-name">{env.name}</span>
                          <div className="environment-actions">
                            {!isEnvMultiSelected && (
                              <RowActionsMenu
                                onExport={() => actions.openExportModal(env)}
                                onSelectAll={selection.selectAllEnvs}
                                isAllSelected={selection.isAllSelected}
                                onRename={() => handleEnvironmentDoubleClick(env)}
                                onDuplicate={() => actions.openCopyModal(env)}
                                onDelete={() => actions.openDeleteModal(env)}
                                onOpenChange={(open) => actions.handleRowMenuOpenChange(env, open)}
                              />
                            )}
                            {activeEnvironmentUid === env.uid ? (
                              <div className="activated-checkmark" title="Active environment">
                                <IconCheck size={16} strokeWidth={2} />
                              </div>
                            ) : (
                              <button
                                className="activate-btn"
                                onClick={(e) => handleActivateEnvironment(e, env)}
                                data-testid="env-activate-btn"
                                title="Activate environment"
                              >
                                <IconCheck size={16} strokeWidth={2} />
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}

                {isCreatingInline && (
                  <div className="environment-item creating" ref={createContainerRef}>
                    <input
                      ref={inputRef}
                      type="text"
                      className="environment-name-input"
                      data-testid="env-create-name-input"
                      value={newEnvName}
                      onChange={handleEnvNameChange}
                      onKeyDown={handleEnvNameKeyDown}
                      placeholder="Environment name..."
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck="false"
                    />
                    <div className="inline-actions">
                      <button
                        className="inline-action-btn save"
                        onClick={handleSaveNewEnv}
                        onMouseDown={(e) => e.preventDefault()}
                        title="Save"
                        data-testid="env-create-save"
                      >
                        <IconCheck size={14} strokeWidth={2} />
                      </button>
                      <button
                        className="inline-action-btn cancel"
                        onClick={handleCancelCreate}
                        onMouseDown={(e) => e.preventDefault()}
                        title="Cancel"
                      >
                        <IconX size={14} strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                )}

                {envNameError && (isCreatingInline || renamingEnvUid) && <div className="env-error">{envNameError}</div>}

                {filteredEnvironments.length === 0 && !isCreatingInline && (
                  <div className="no-env-file" data-testid="workspace-env-empty">
                    <span>No environments</span>
                  </div>
                )}

                {showCreateRow && (
                  <>
                    <button
                      type="button"
                      className="environment-item create-from-search"
                      data-testid="workspace-env-create-from-search"
                      onClick={handleCreateRowClick}
                    >
                      <span className="create-from-search-label">
                        <IconPlus size={14} strokeWidth={1.5} />
                        <span className="environment-name">
                          Create <strong>{`"${trimmedSearchText}"`}</strong>
                        </span>
                      </span>
                    </button>
                    {createRowError && (
                      <div className="env-error" data-testid="workspace-env-create-from-search-error">
                        {createRowError}
                      </div>
                    )}
                  </>
                )}
              </div>
            </CollapsibleSection>

            <CollapsibleSection
              title=".env Files"
              testId="dotenv-files-section"
              expanded={dotEnvExpanded}
              onToggle={() => setDotEnvExpanded(!dotEnvExpanded)}
              badge={dotEnvFiles.length}
              actions={(
                <button
                  className="btn-action"
                  onClick={handleCreateDotEnvInlineClick}
                  title="Create .env file"
                  data-testid="create-dotenv-file"
                >
                  <IconPlus size={14} strokeWidth={1.5} />
                </button>
              )}
            >
              <div className="environments-list">
                {dotEnvFiles.map((file) => (
                  <div
                    key={file.filename}
                    data-testid="dotenv-file-item"
                    className={classnames('environment-item', {
                      active: activeView === 'dotenv' && selectedDotEnvFile === file.filename
                    })}
                    onClick={() => handleDotEnvClick(file.filename)}
                  >
                    <span className="environment-name">{file.filename}</span>
                  </div>
                ))}

                {isCreatingDotEnvInline && (
                  <div className="environment-item creating" ref={dotEnvCreateContainerRef}>
                    <input
                      ref={dotEnvInputRef}
                      type="text"
                      className="environment-name-input"
                      data-testid="dotenv-name-input"
                      value={newDotEnvName}
                      onChange={handleDotEnvNameChange}
                      onKeyDown={handleDotEnvNameKeyDown}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck="false"
                    />
                    <div className="inline-actions">
                      <button
                        className="inline-action-btn save"
                        onClick={handleSaveNewDotEnv}
                        onMouseDown={(e) => e.preventDefault()}
                        title="Create"
                      >
                        <IconCheck size={14} strokeWidth={2} />
                      </button>
                      <button
                        className="inline-action-btn cancel"
                        onClick={handleCancelDotEnvCreate}
                        onMouseDown={(e) => e.preventDefault()}
                        title="Cancel"
                      >
                        <IconX size={14} strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                )}

                {dotEnvNameError && isCreatingDotEnvInline && <div className="env-error">{dotEnvNameError}</div>}

                {dotEnvFiles.length === 0 && !isCreatingDotEnvInline && (
                  <div className="no-env-file">
                    <span>No .env files</span>
                  </div>
                )}
              </div>
            </CollapsibleSection>
          </div>
        </div>

        <div
          className="sidebar-resize-handle"
          onMouseDown={handleSidebarDragStart}
          onKeyDown={handleSidebarKeyDown}
          tabIndex={0}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize environment list"
          aria-valuenow={sidebarWidth}
          aria-valuemin={180}
          aria-valuemax={480}
          data-testid="environment-sidebar-resize-handle"
        />

        {renderContent()}
      </div>
    </StyledWrapper>
  );
};

export default EnvironmentList;
