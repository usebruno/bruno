import React from 'react';
import { Tooltip } from 'react-tooltip';
import MenuDropdown from 'ui/MenuDropdown';
import SegmentedControl from 'ui/SegmentedControl';
import { IconChevronDown } from '@tabler/icons';
import { COLLECTION_SOURCE, COLLECTION_SOURCE_ITEMS } from '../apiSpecSources';

const NO_COLLECTIONS_HINT = 'No collections in this workspace';

const CollectionSourceFields = ({
  collectionUid,
  collectionLocation,
  environment,
  collectionError,
  collectionLocationError,
  isWorkspaceSource,
  workspaceCollections,
  selectedWorkspaceCollection,
  environmentNames,
  loadError,
  onSelectSource,
  onSelectCollection,
  onSelectEnvironment,
  onBrowseCollection
}) => {
  const hasWorkspaceCollections = workspaceCollections.length > 0;

  const sourceItems = COLLECTION_SOURCE_ITEMS.map((item) => (
    item.value === COLLECTION_SOURCE.WORKSPACE && !hasWorkspaceCollections
      ? { ...item, disabled: true, className: 'segment-no-collections' }
      : item
  ));

  const collectionItems = workspaceCollections.map((collection) => ({
    id: collection.uid,
    label: <span data-testid="api-spec-collection-menu-item">{collection.name}</span>,
    ariaLabel: collection.name,
    title: collection.name,
    onClick: () => onSelectCollection(collection.uid)
  }));

  const environmentItems = environmentNames.map((environmentName) => ({
    id: environmentName,
    label: environmentName,
    onClick: () => onSelectEnvironment(environmentName)
  }));

  return (
    <>
      <div className="collection-source-control">
        <SegmentedControl
          ariaLabel="Collection source"
          name="collectionSource"
          value={isWorkspaceSource ? COLLECTION_SOURCE.WORKSPACE : COLLECTION_SOURCE.FILESYSTEM}
          onChange={onSelectSource}
          items={sourceItems}
          size="sm"
          data-testid="api-spec-collection-source"
        />
        {hasWorkspaceCollections ? null : (
          <Tooltip
            anchorSelect=".segment-no-collections"
            content={NO_COLLECTIONS_HINT}
            className="api-spec-hint-tooltip"
            place="top"
            data-testid="api-spec-no-collections"
          />
        )}
      </div>

      {isWorkspaceSource ? (
        <>
          <MenuDropdown
            items={collectionItems}
            selectedItemId={collectionUid}
            data-testid="api-spec-collection-dropdown"
            menuClassName="max-h-44 overflow-y-auto"
            placement="bottom-start"
            appendTo={() => document.body}
            popperOptions={{ strategy: 'fixed' }}
            offset={[0, 0]}
            sameWidth
          >
            <button
              type="button"
              id="collection-select"
              className="collection-select-trigger flex items-center justify-between cursor-pointer mt-1.5 w-full"
              data-testid="api-spec-collection-trigger"
            >
              <span className={selectedWorkspaceCollection ? 'truncate' : 'truncate placeholder'}>
                {selectedWorkspaceCollection?.name || 'Choose a collection'}
              </span>
              <IconChevronDown className="caret" size={14} strokeWidth={2} />
            </button>
          </MenuDropdown>
          {loadError || collectionError ? (
            <div className="text-red-500 break-words">{loadError || collectionError}</div>
          ) : null}
        </>
      ) : (
        <>
          <input
            id="collection-location"
            data-testid="api-spec-collection-location"
            type="text"
            name="collectionLocation"
            readOnly={true}
            placeholder="Select collection folder"
            className="block textbox mt-1.5 w-full cursor-pointer"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
            title={collectionLocation}
            value={collectionLocation}
            onClick={onBrowseCollection}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onBrowseCollection();
              }
            }}
          />
          {loadError || collectionLocationError ? (
            <div className="text-red-500 break-words">{loadError || collectionLocationError}</div>
          ) : null}

          {collectionLocation ? (
            <div className="mt-1">
              <span className="text-link cursor-pointer hover:underline" onClick={onBrowseCollection}>
                Browse
              </span>
            </div>
          ) : null}
        </>
      )}

      {environmentNames.length ? (
        <>
          <label htmlFor="api-spec-environment" className="flex items-center font-semibold mt-5">
            Environment
          </label>
          <MenuDropdown
            items={environmentItems}
            selectedItemId={environment}
            data-testid="api-spec-environment-dropdown"
            menuClassName="max-h-40 overflow-y-auto"
            placement="bottom-start"
            appendTo={() => document.body}
            popperOptions={{ strategy: 'fixed' }}
            offset={[0, 0]}
            sameWidth
          >
            <button
              type="button"
              id="api-spec-environment"
              className="collection-select-trigger flex items-center justify-between cursor-pointer mt-2 w-full"
              data-testid="api-spec-environment-trigger"
            >
              <span className="truncate">{environment}</span>
              <IconChevronDown className="caret" size={14} strokeWidth={2} />
            </button>
          </MenuDropdown>
        </>
      ) : null}
    </>
  );
};

export default CollectionSourceFields;
