import { useSelector, useDispatch } from 'react-redux';
import { IconPlus, IconFolder, IconDownload, IconFileCode } from '@tabler/icons';
import { openCollectionModal } from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { showBulkMigrateToYmlModal } from 'providers/ReduxStore/slices/bulk-collection-migration';
import useCreateCollectionInWorkspace from 'hooks/useCreateCollectionInWorkspace';
import useBruCollectionsInWorkspace from 'hooks/useBruCollectionsInWorkspace';
import { pluralizeWord } from 'utils/common';
import { OPEN_COLLECTION_PAGE } from 'utils/common/constants';
import Button from 'ui/Button';
import CollectionsList from './CollectionsList';
import WorkspaceDocs from '../WorkspaceDocs';
import StyledWrapper from './StyledWrapper';

const WorkspaceOverview = ({ workspace }) => {
  const dispatch = useDispatch();
  const { globalEnvironments } = useSelector((state) => state.globalEnvironments);

  const workspaceCollectionsCount = workspace?.collections?.length || 0;

  const workspaceEnvironmentsCount = globalEnvironments?.length || 0;

  const { createCollection: handleCreateCollection, isCreatingCollection } = useCreateCollectionInWorkspace(workspace);
  const { bruCollections } = useBruCollectionsInWorkspace(workspace?.uid);

  const handleConvertToYml = () => {
    dispatch(showBulkMigrateToYmlModal({ workspaceUid: workspace.uid }));
  };

  const handleOpenCollection = () => {
    dispatch(openCollectionModal(OPEN_COLLECTION_PAGE.CHOOSE_FOLDER));
  };

  const handleImportCollection = () => {
    dispatch(openCollectionModal(OPEN_COLLECTION_PAGE.IMPORT));
  };

  return (
    <StyledWrapper>
      <div className="overview-layout">
        <div className="overview-main">
          <div className="stats-row">
            <div className="stat-item">
              <span className="stat-value">{workspaceCollectionsCount}</span>
              <span className="stat-label">Collections</span>
            </div>
            <div className="stat-item">
              <span className="stat-value">{workspaceEnvironmentsCount}</span>
              <span className="stat-label">Environments</span>
            </div>
          </div>

          <div className="quick-actions-section" data-testid="workspace-quick-actions">
            <div className="section-title">Quick Actions</div>
            <div className="quick-actions-buttons">
              <Button
                color="light"
                size="sm"
                icon={<IconPlus size={14} strokeWidth={1.5} />}
                onClick={handleCreateCollection}
                disabled={isCreatingCollection}
              >
                Create Collection
              </Button>
              <Button
                color="light"
                size="sm"
                icon={<IconFolder size={14} strokeWidth={1.5} />}
                onClick={handleOpenCollection}
              >
                Open Collection
              </Button>
              <Button
                color="light"
                size="sm"
                icon={<IconDownload size={14} strokeWidth={1.5} />}
                onClick={handleImportCollection}
              >
                Import Collection
              </Button>
            </div>
          </div>

          {bruCollections.length > 0 && (
            <div className="bru-format-banner" data-testid="workspace-bru-format-banner">
              <IconFileCode size={18} strokeWidth={1.5} className="bru-format-banner-icon" />
              <div className="bru-format-banner-text">
                <div className="bru-format-banner-title">
                  {bruCollections.length} {pluralizeWord('collection', bruCollections.length)}{' '}
                  {bruCollections.length === 1 ? 'uses' : 'use'} the BRU file format
                </div>
                <div className="bru-format-banner-description">
                  Convert {bruCollections.length === 1 ? 'it' : 'them'} to YML, Bruno's default format, in one step.
                </div>
              </div>
              <Button
                color="secondary"
                variant="outline"
                size="sm"
                onClick={handleConvertToYml}
                data-testid="workspace-convert-to-yml-button"
              >
                Convert to YML
              </Button>
            </div>
          )}

          <div className="collections-section">
            <div className="section-title">Collections</div>
            <CollectionsList workspace={workspace} />
          </div>
        </div>

        <div className="overview-docs">
          <WorkspaceDocs key={workspace?.uid} workspace={workspace} />
        </div>
      </div>
    </StyledWrapper>
  );
};

export default WorkspaceOverview;
