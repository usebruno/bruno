import { useState } from 'react';
import toast from 'react-hot-toast';
import get from 'lodash/get';
import { useDispatch, useSelector, useStore } from 'react-redux';
import {
  IconArrowsSort,
  IconDotsVertical,
  IconDownload,
  IconFolder,
  IconPlus,
  IconSearch,
  IconSortAscendingLetters,
  IconSortDescendingLetters,
  IconSquareX,
  IconBox,
  IconChecks,
  IconTerminal2
} from '@tabler/icons';

import { importCollection, importCollectionFromZip, newHttpRequest, saveAllWorkspaceDrafts } from 'providers/ReduxStore/slices/collections/actions';
import { sortCollections } from 'providers/ReduxStore/slices/collections/index';
import { savePreferences, setIsCreatingCollection, setIsImportingCollection, setIsOpeningCollection, toggleSidebarSearch } from 'providers/ReduxStore/slices/app';
import { flattenItems, isItemTransientRequest, getWorkspaceCollections, hasWorkspaceDrafts } from 'utils/collections';
import { selectCollections, selectCollectionSortOrder, selectActiveWorkspace } from 'src/selectors/collections';
import { sanitizeName } from 'utils/common/regex';
import { formatIpcError } from 'utils/common/error';
import filter from 'lodash/filter';

import MenuDropdown from 'ui/MenuDropdown';
import ActionIcon from 'ui/ActionIcon';
import ImportCollection from 'components/Sidebar/ImportCollection';
import ImportCollectionLocation from 'components/Sidebar/ImportCollectionLocation';
import BulkImportCollectionLocation from 'components/Sidebar/BulkImportCollectionLocation';
import CloneGitRepository from 'components/Sidebar/CloneGitRespository';
import RemoveCollections from 'components/Sidebar/Collections/Collection/RemoveCollections/index';
import CreateCollection from 'components/Sidebar/CreateCollection';
import PostmanPackageReport from 'components/Sidebar/PostmanPackageReport';
import usePostmanPackagePrompt from 'hooks/usePostmanPackagePrompt';
import WelcomeModal from 'components/WelcomeModal';
import Collections from 'components/Sidebar/Collections';
import SidebarSection from 'components/Sidebar/SidebarSection';
import { openDevtoolsAndSwitchToTerminal } from 'utils/terminal';
import useKeybinding from 'hooks/useKeybinding';
import useKeybindingDisplayText from 'hooks/useKeybindingDisplayText';

const CollectionsSection = () => {
  const dispatch = useDispatch();
  const showSearch = useSelector((state) => state.app.showSidebarSearch);

  const activeWorkspace = useSelector(selectActiveWorkspace);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const hasUnsavedChanges = useSelector((state) =>
    actionsMenuOpen
    && hasWorkspaceDrafts({
      collections: selectCollections(state),
      workspaces: state.workspaces.workspaces,
      activeWorkspace: selectActiveWorkspace(state)
    })
  );

  const store = useStore();
  const collectionSortOrder = useSelector(selectCollectionSortOrder);
  const isCreatingCollection = useSelector((state) => state.app.isCreatingCollection);
  const isImportingCollection = useSelector((state) => state.app.isImportingCollection);
  const preferences = useSelector((state) => state.app.preferences);
  const [collectionsToClose, setCollectionsToClose] = useState([]);

  const [importData, setImportData] = useState(null);
  const [createCollectionModalOpen, setCreateCollectionModalOpen] = useState(false);
  const [advancedCreateName, setAdvancedCreateName] = useState('');
  const [importCollectionLocationModalOpen, setImportCollectionLocationModalOpen] = useState(false);
  const [showCloneGitModal, setShowCloneGitModal] = useState(false);
  const [gitRepositoryUrl, setGitRepositoryUrl] = useState(null);
  const { postmanPackagePrompt, clearPostmanPackagePrompt, handleImportResolved } = usePostmanPackagePrompt();

  const closeImportCollectionModal = () => dispatch(setIsImportingCollection(false));

  // Import collection shortcut
  useKeybinding('importCollection', () => {
    dispatch(setIsImportingCollection(true));
    return false;
  });
  const getKeybindingDisplayText = useKeybindingDisplayText();

  // Default to true (don't show modal) so that:
  // 1. Existing users who upgrade (no hasSeenWelcomeModal in their prefs) don't see it
  // 2. The modal doesn't flash before preferences are loaded from the electron process
  // Only genuinely new users will have hasSeenWelcomeModal explicitly set to false by onboarding
  const hasSeenWelcomeModal = get(preferences, 'onboarding.hasSeenWelcomeModal', true);
  const showWelcomeModal = !hasSeenWelcomeModal;

  const handleDismissWelcomeModal = () => {
    const updatedPreferences = {
      ...preferences,
      onboarding: {
        ...preferences.onboarding,
        hasSeenWelcomeModal: true
      }
    };
    dispatch(savePreferences(updatedPreferences)).catch(() => {
      toast.error('Failed to save preferences');
    });
  };

  const getActiveWorkspaceCollections = () => {
    const state = store.getState();
    return getWorkspaceCollections({
      collections: selectCollections(state),
      workspaces: state.workspaces.workspaces,
      activeWorkspace
    });
  };

  const handleImportCollection = ({ rawData, type, repositoryUrl, ...rest }) => {
    closeImportCollectionModal();

    if (type === 'git-repository') {
      setGitRepositoryUrl(repositoryUrl);
      setShowCloneGitModal(true);
      return;
    }

    setImportData({ rawData, type, ...rest });
    setImportCollectionLocationModalOpen(true);
  };

  const handleImportCollectionLocation = (convertedCollection, collectionLocation, options = {}) => {
    const importAction = options.isZipImport
      ? importCollectionFromZip(convertedCollection.zipFilePath, collectionLocation)
      : importCollection(convertedCollection, collectionLocation, options);

    dispatch(importAction)
      .then((importedItem) => {
        setImportCollectionLocationModalOpen(false);
        setImportData(null);
        handleImportResolved(convertedCollection, importedItem);
      })
      .catch((err) => {
        toast.error(formatIpcError(err) || 'Failed to import collection');
      });
  };

  const handleCloseGitModal = () => {
    setShowCloneGitModal(false);
    setGitRepositoryUrl(null);
  };

  const handleToggleSearch = () => {
    dispatch(toggleSidebarSearch());
  };

  const handleSortCollections = () => {
    let order;
    switch (collectionSortOrder) {
      case 'default':
        order = 'alphabetical';
        break;
      case 'alphabetical':
        order = 'reverseAlphabetical';
        break;
      case 'reverseAlphabetical':
        order = 'default';
        break;
      default:
        order = 'default';
        break;
    }
    dispatch(sortCollections({ order }));
  };

  const getSortIcon = () => {
    switch (collectionSortOrder) {
      case 'alphabetical':
        return IconSortDescendingLetters;
      case 'reverseAlphabetical':
        return IconArrowsSort;
      default:
        return IconSortAscendingLetters;
    }
  };

  const getSortLabel = () => {
    switch (collectionSortOrder) {
      case 'alphabetical':
        return 'Sort Z-A';
      case 'reverseAlphabetical':
        return 'Clear sort';
      default:
        return 'Sort A-Z';
    }
  };

  const selectAllCollectionsToClose = () => {
    setCollectionsToClose(getActiveWorkspaceCollections().map((c) => c.uid));
  };

  const clearCollectionsToClose = () => {
    setCollectionsToClose([]);
  };

  const handleOpenCollection = () => {
    dispatch(setIsOpeningCollection(true));
  };

  const handleStartRequest = () => {
    const scratchCollectionUid = activeWorkspace?.scratchCollectionUid;
    if (!scratchCollectionUid) {
      toast.error('Unable to create request');
      return;
    }

    const scratchCollection = selectCollections(store.getState()).find((c) => c.uid === scratchCollectionUid);
    if (!scratchCollection) {
      toast.error('Unable to create request');
      return;
    }

    const allItems = flattenItems(scratchCollection.items || []);
    const transientRequests = filter(allItems, (item) => isItemTransientRequest(item));
    let maxNumber = 0;
    transientRequests.forEach((item) => {
      const match = item.name?.match(/^Untitled (\d+)$/);
      if (match) {
        const number = parseInt(match[1], 10);
        if (number > maxNumber) {
          maxNumber = number;
        }
      }
    });
    const requestName = `Untitled ${maxNumber + 1}`;
    const filename = sanitizeName(requestName);

    dispatch(
      newHttpRequest({
        requestName,
        filename,
        requestType: 'http-request',
        requestUrl: '',
        requestMethod: 'GET',
        collectionUid: scratchCollectionUid,
        itemUid: null,
        isTransient: true
      })
    ).catch((err) => {
      toast.error('An error occurred while creating the request');
    });
  };

  const handleOpenAdvancedCreate = (name) => {
    dispatch(setIsCreatingCollection(false));
    setAdvancedCreateName(name || '');
    setCreateCollectionModalOpen(true);
  };

  const addDropdownItems = [
    {
      id: 'create',
      leftSection: IconPlus,
      label: 'Create collection',
      onClick: () => {
        dispatch(setIsCreatingCollection(true));
      }
    },
    {
      id: 'open',
      leftSection: IconFolder,
      label: 'Open collection',
      onClick: () => {
        handleOpenCollection();
      }
    },
    {
      id: 'import',
      leftSection: IconDownload,
      label: 'Import collection',
      shortcut: getKeybindingDisplayText('importCollection'),
      onClick: () => {
        dispatch(setIsImportingCollection(true));
      }
    }
  ];

  const actionsDropdownItems = [
    {
      id: 'sort',
      leftSection: getSortIcon(),
      label: getSortLabel(),
      onClick: () => {
        handleSortCollections();
      }
    },
    {
      id: 'close-all',
      leftSection: IconSquareX,
      label: 'Close all',
      onClick: () => {
        selectAllCollectionsToClose();
      }
    },
    {
      id: 'open-in-terminal',
      leftSection: IconTerminal2,
      label: 'Open in Terminal',
      shortcut: getKeybindingDisplayText('openTerminal'),
      onClick: () => {
        openDevtoolsAndSwitchToTerminal(dispatch, activeWorkspace?.pathname);
      }
    },
    {
      id: 'save-all',
      leftSection: IconChecks,
      label: 'Save all',
      shortcut: getKeybindingDisplayText('saveAllWorkspace'),
      disabled: !hasUnsavedChanges,
      onClick: () => {
        dispatch(saveAllWorkspaceDrafts());
      }
    }
  ];

  const sectionActions = (
    <>
      <ActionIcon
        onClick={handleToggleSearch}
        label="Search requests"
        data-testid="sidebar-search-toggle"
      >
        <IconSearch size={14} stroke={1.5} aria-hidden="true" />
      </ActionIcon>

      <MenuDropdown
        data-testid="collections-header-add-menu"
        items={addDropdownItems}
        placement="bottom-end"
      >
        <ActionIcon
          label="Add new collection"
        >
          <IconPlus size={14} stroke={1.5} aria-hidden="true" />
        </ActionIcon>
      </MenuDropdown>

      <MenuDropdown
        data-testid="collections-header-actions-menu"
        items={actionsDropdownItems}
        placement="bottom-end"
        opened={actionsMenuOpen}
        onChange={setActionsMenuOpen}
      >
        <ActionIcon
          label="More actions"
        >
          <IconDotsVertical size={14} stroke={1.5} aria-hidden="true" />
        </ActionIcon>
      </MenuDropdown>

      {collectionsToClose.length > 0 && (
        <RemoveCollections collectionUids={collectionsToClose} onClose={clearCollectionsToClose} />
      )}
    </>
  );

  return (
    <>
      {showWelcomeModal && (
        <WelcomeModal
          onDismiss={handleDismissWelcomeModal}
          onImportCollection={() => {
            handleDismissWelcomeModal();
            dispatch(setIsImportingCollection(true));
          }}
          onCreateCollection={() => {
            handleDismissWelcomeModal();
            setCreateCollectionModalOpen(true);
          }}
          onOpenCollection={() => {
            handleDismissWelcomeModal();
            handleOpenCollection();
          }}
          onStartRequest={() => {
            handleDismissWelcomeModal();
            handleStartRequest();
          }}
        />
      )}
      {createCollectionModalOpen && (
        <CreateCollection
          onClose={() => {
            setCreateCollectionModalOpen(false);
            setAdvancedCreateName('');
          }}
          initialCollectionName={advancedCreateName}
        />
      )}
      {isImportingCollection && (
        <ImportCollection
          onClose={closeImportCollectionModal}
          handleSubmit={handleImportCollection}
        />
      )}
      {importCollectionLocationModalOpen && importData && (importData.type !== 'multiple' && importData.type !== 'bulk') && (
        <ImportCollectionLocation
          rawData={importData.rawData}
          format={importData.type}
          sourceUrl={importData.sourceUrl}
          filePath={importData.filePath}
          rawContent={importData.rawContent}
          onClose={() => setImportCollectionLocationModalOpen(false)}
          handleSubmit={handleImportCollectionLocation}
        />
      )}
      {importCollectionLocationModalOpen && importData && (importData.type === 'multiple' || importData.type === 'bulk') && (
        <BulkImportCollectionLocation
          importData={importData}
          onClose={() => setImportCollectionLocationModalOpen(false)}
          handleSubmit={handleImportCollectionLocation}
        />
      )}
      {showCloneGitModal && (
        <CloneGitRepository
          onClose={handleCloseGitModal}
          onFinish={handleCloseGitModal}
          collectionRepositoryUrl={gitRepositoryUrl}
        />
      )}
      {postmanPackagePrompt && (
        <PostmanPackageReport
          key={postmanPackagePrompt.collectionPath}
          report={postmanPackagePrompt.report}
          collectionPath={postmanPackagePrompt.collectionPath}
          onClose={clearPostmanPackagePrompt}
        />
      )}
      <SidebarSection
        id="collections"
        title="Collections"
        icon={IconBox}
        actions={sectionActions}
      >
        <Collections
          showSearch={showSearch}
          isCreatingCollection={isCreatingCollection}
          onCreateClick={() => dispatch(setIsCreatingCollection(true))}
          onDismissCreate={() => dispatch(setIsCreatingCollection(false))}
          onOpenAdvancedCreate={handleOpenAdvancedCreate}
        />
      </SidebarSection>
    </>
  );
};

export default CollectionsSection;
