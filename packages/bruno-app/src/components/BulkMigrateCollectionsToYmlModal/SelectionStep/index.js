import React from 'react';
import { IconBox } from '@tabler/icons';
import { pluralizeWord } from 'utils/common';
import Checkbox from 'ui/Checkbox';
import ListGroup from 'ui/ListGroup';
import StatusBadge from 'ui/StatusBadge';
import StyledWrapper from './StyledWrapper';

const YML_FORMAT_ANNOUNCEMENT_URL = 'https://blog.usebruno.com/making-yaml-the-default-in-bruno-v3.1';

const SELECT_ALL_ROW = { isSelectAllRow: true };

const SelectionStep = ({
  workspaceName,
  candidates,
  ymlCollectionsCount,
  selectedUids,
  selectedCount,
  allSelected,
  draftsByUid,
  onToggleCollection,
  onToggleAll
}) => {
  if (candidates.length === 0) {
    return (
      <p data-testid="bulk-migrate-empty">
        All open collections in this workspace are already in YML format.
      </p>
    );
  }

  const renderRow = (row) => {
    if (row.isSelectAllRow) {
      return (
        <ListGroup.Item className="select-all-row" actions={<span className="row-meta">{selectedCount} of {candidates.length} selected</span>}>
          <Checkbox
            checked={allSelected}
            indeterminate={selectedCount > 0 && !allSelected}
            onChange={onToggleAll}
            label="Select all"
            data-testid="bulk-migrate-select-all"
          />
        </ListGroup.Item>
      );
    }

    const collection = row;
    const checkboxId = `bulk-migrate-${collection.uid}`;
    const draftsCount = draftsByUid[collection.uid].length;

    return (
      <ListGroup.Item
        leading={(
          <div className="flex items-center gap-2">
            <Checkbox
              id={checkboxId}
              checked={selectedUids.includes(collection.uid)}
              onChange={() => onToggleCollection(collection.uid)}
              data-testid="bulk-migrate-row-checkbox"
            />
            <IconBox size={16} strokeWidth={1.5} className="row-icon" aria-hidden />
          </div>
        )}
        data-testid="bulk-migrate-row"
        data-collection-name={collection.name}
      >
        <label htmlFor={checkboxId} className="row-label">
          <span className="flex items-center gap-2 min-w-0">
            <span className="row-name truncate">{collection.name}</span>
            {draftsCount > 0 && (
              <StatusBadge status="warning" size="xs">{draftsCount} unsaved</StatusBadge>
            )}
          </span>
          <span className="row-path truncate">{collection.pathname}</span>
        </label>
      </ListGroup.Item>
    );
  };

  return (
    <StyledWrapper>
      <p className="mb-3">
        Convert the collections in <strong>{workspaceName}</strong> from <code>.bru</code> to <code>.yml</code>,
        Bruno's default file format.{' '}
        <a href={YML_FORMAT_ANNOUNCEMENT_URL} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">
          Learn more &#x2197;
        </a>
      </p>
      <ListGroup
        items={[SELECT_ALL_ROW, ...candidates]}
        getKey={(row) => (row.isSelectAllRow ? 'select-all' : row.uid)}
        renderItem={renderRow}
        maxWidth="100%"
      />
      {ymlCollectionsCount > 0 && (
        <p className="mt-2 text-xs text-muted" data-testid="bulk-migrate-yml-count">
          {ymlCollectionsCount} other {pluralizeWord('collection', ymlCollectionsCount)} in this workspace
          already {ymlCollectionsCount === 1 ? 'uses' : 'use'} YML.
        </p>
      )}
      <ul className="selection-notes mt-4 ml-5 list-disc text-muted flex flex-col gap-1">
        <li>Collections are converted one at a time. If one fails or you cancel, it is restored exactly as it was.</li>
        <li>Open tabs of each collection are closed while it converts.</li>
      </ul>
    </StyledWrapper>
  );
};

export default SelectionStep;
