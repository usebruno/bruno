import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import get from 'lodash/get';
import {
  IconAppWindow,
  IconCode,
  IconFileCode,
  IconFileOff,
  IconRun,
  IconServer2,
  IconSettings,
  IconTransform,
  IconVariable,
  IconX
} from '@tabler/icons';
import IconSparkles from 'components/Icons/IconSparkles';
import OpenAPISyncIcon from 'components/Icons/OpenAPISync';
import { toggleCollectionFileMode } from 'providers/ReduxStore/slices/collections';
import { toggleAiSidebar } from 'providers/ReduxStore/slices/chat';
import { showAiSidebar, toggleVariablesSidebar } from 'providers/ReduxStore/slices/app';
import { showMigrateToYmlModal } from 'providers/ReduxStore/slices/collection-migration';
import { addTab, setTabAppPreview } from 'providers/ReduxStore/slices/tabs';
import { selectActiveTab, selectActiveTabUid } from 'src/selectors/tab';
import { findItemInCollection, findItemInCollectionByPathname } from 'utils/collections';
import { uuid } from 'utils/common';
import { getLocalStorageValue, setLocalStorageValue } from 'utils/common/localStorage';
import { useIsMockServerEnabled } from 'utils/mock-server/is-enabled';
import { getMockServerInstances, openMockServerDashboard } from 'utils/mock-server/mock-server-instances';
import { useTheme } from 'providers/Theme';
import CreateMockServerModal from 'components/MockServer/CreateMockServerModal';
import JsSandboxMode from 'components/SecuritySettings/JsSandboxMode';
import Tooltip from 'ui/Tooltip';
import ActionIcon from 'ui/ActionIcon';
import EnvironmentPicker from '../EnvironmentPicker';
import MoreActionsButton from '../MoreActionsButton';

const readDismissedCollections = () => {
  try {
    const raw = getLocalStorageValue('bruno.migrateToYmlPill.dismissed', null);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const CollectionHeaderActions = ({ collection }) => {
  const dispatch = useDispatch();
  const { theme } = useTheme();
  const activeWorkspaceUid = useSelector((state) => state.workspaces.activeWorkspaceUid);
  const activeTabUid = useSelector(selectActiveTabUid);
  const focusedTab = useSelector(selectActiveTab);
  const preferences = useSelector((state) => state.app.preferences);
  const isAiEnabled = get(preferences, 'ai.enabled', false);
  const isAiSidebarOpen = useSelector((state) => state.chat.isOpen);
  const isVariablesSidebarOpen = useSelector((state) => state.app.isVariablesSidebarOpen);
  const isMockServerEnabled = useIsMockServerEnabled();
  const mockServerInstances = useSelector((state) => getMockServerInstances(state, activeWorkspaceUid));
  const collectionUpdates = useSelector((state) => state.openapiSync?.collectionUpdates || {});
  const syncSourceStatus = useSelector((state) => state.openapiSync?.sourceStates?.[collection.uid]?.status);

  const [showCreateMockServerModal, setShowCreateMockServerModal] = useState(false);
  const [migratePillDismissed, setMigratePillDismissed] = useState(true);

  useEffect(() => {
    if (!collection.pathname) return;
    const dismissed = readDismissedCollections();
    setMigratePillDismissed(dismissed.includes(collection.pathname));
  }, [collection.pathname]);

  // Active request (used by the Request / App / File view-mode toggle)
  const activeItem = focusedTab
    ? (findItemInCollection(collection, activeTabUid)
      || (focusedTab.pathname ? findItemInCollectionByPathname(collection, focusedTab.pathname) : null))
    : null;
  const isHttpRequestActive = activeItem?.type === 'http-request';
  const activeItemSource = activeItem ? activeItem.draft || activeItem : null;
  // The "Enable App" request setting (persisted as app.enabled) gates the whole
  // Request/App/File mode toggle.
  const appAvailable = isHttpRequestActive && get(activeItemSource, 'app.enabled', false) === true;
  const appEnabled = appAvailable && focusedTab?.appPreview !== false;

  const hasOpenApiSyncConfigured = collection.brunoConfig?.openapi?.[0]?.sourceUrl;
  const hasOpenApiUpdates = hasOpenApiSyncConfigured && collectionUpdates[collection.uid]?.hasUpdates;
  const isOpenApiSourcePending = hasOpenApiSyncConfigured && syncSourceStatus === 'pending';
  // A check result belongs to the approved source; once it is pending or dismissed the result is stale.
  const showOpenApiCheckResult = syncSourceStatus === 'approved';
  const hasOpenApiError = hasOpenApiSyncConfigured && collectionUpdates[collection.uid]?.error;

  const handleToggleAppMode = (enabled) => {
    if (isHttpRequestActive) {
      dispatch(setTabAppPreview({ uid: focusedTab.uid, appPreview: enabled }));
    }
  };

  const dismissMigratePill = (e) => {
    e?.stopPropagation();
    if (!collection.pathname) return;
    const dismissed = readDismissedCollections();
    if (!dismissed.includes(collection.pathname)) {
      dismissed.push(collection.pathname);
      setLocalStorageValue('bruno.migrateToYmlPill.dismissed', JSON.stringify(dismissed));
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

  const handleRun = () => {
    dispatch(
      addTab({
        uid: uuid(),
        collectionUid: collection.uid,
        type: 'collection-runner'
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

  return (
    <>
      {showCreateMockServerModal && (
        <CreateMockServerModal
          defaultCollectionUid={collection.uid}
          onClose={() => setShowCreateMockServerModal(false)}
        />
      )}
      {appAvailable && (
        <div className="mode-toggle" data-testid="view-mode-toggle">
          <Tooltip content="Request" place="bottom">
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
          </Tooltip>
          <Tooltip content="App" place="bottom">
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
          </Tooltip>
          <Tooltip content="File" place="bottom">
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
          </Tooltip>
        </div>
      )}
      <Tooltip content="Variables" place="bottom">
        <ActionIcon
          onClick={() => dispatch(toggleVariablesSidebar())}
          aria-label="Variables"
          size="sm"
          data-testid="variables-sidebar-toggle"
          className={isVariablesSidebarOpen ? 'active' : ''}
        >
          <IconVariable size={16} strokeWidth={1.5} />
        </ActionIcon>
      </Tooltip>
      {isAiEnabled && (
        <Tooltip content="AI Assistant" place="bottom">
          <ActionIcon
            onClick={() => dispatch(isAiSidebarOpen ? toggleAiSidebar() : showAiSidebar())}
            aria-label="AI Assistant"
            size="sm"
            data-testid="ai-assistant"
            className={isAiSidebarOpen ? 'active' : ''}
          >
            <IconSparkles size={16} strokeWidth={1.5} />
          </ActionIcon>
        </Tooltip>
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
        <Tooltip
          content={isOpenApiSourcePending ? 'OpenAPI sync source needs review' : !showOpenApiCheckResult ? 'OpenAPI' : hasOpenApiError ? 'OpenAPI Error' : hasOpenApiUpdates ? 'OpenAPI Updates Available' : 'OpenAPI'}
          place="bottom"
        >
          <ActionIcon onClick={viewOpenApiSync} aria-label="OpenAPI" size="sm" className="relative">
            <OpenAPISyncIcon size={15} />
            {(isOpenApiSourcePending || (showOpenApiCheckResult && (hasOpenApiUpdates || hasOpenApiError))) && (
              <span
                className="absolute top-0 right-0 w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: hasOpenApiError && !isOpenApiSourcePending ? theme.status.danger.text : theme.status.warning.text }}
                data-testid={isOpenApiSourcePending ? 'openapi-sync-source-pending-dot' : undefined}
              />
            )}
          </ActionIcon>
        </Tooltip>
      )}
      {/* Runner - always visible */}
      <Tooltip content="Runner" place="bottom">
        <ActionIcon onClick={handleRun} aria-label="Runner" size="sm" data-testid="runner">
          <IconRun size={16} strokeWidth={1.5} />
        </ActionIcon>
      </Tooltip>
      {/* JS Sandbox Mode - always visible */}
      <JsSandboxMode collection={collection} />
      <MoreActionsButton items={overflowMenuItems} menuTestId="more-actions" />
      <EnvironmentPicker collection={collection} isScratchCollection={false} />
    </>
  );
};

export default CollectionHeaderActions;
