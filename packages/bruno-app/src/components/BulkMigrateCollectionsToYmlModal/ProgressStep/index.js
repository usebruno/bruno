import React, { useState } from 'react';
import {
  IconCircleCheck,
  IconCircleDashed,
  IconCircleMinus,
  IconCircleX,
  IconLoader2
} from '@tabler/icons';
import ListGroup from 'ui/ListGroup';
import StyledWrapper from './StyledWrapper';

const PHASE_LABELS = {
  parsing: 'Converting files',
  writing: 'Writing yml files',
  finalizing: 'Removing bru files'
};

const ItemStatusIcon = ({ status }) => {
  const iconProps = { 'size': 16, 'strokeWidth': 1.75, 'aria-hidden': true };
  switch (status) {
    case 'done':
      return <IconCircleCheck {...iconProps} className="status-icon status-done" />;
    case 'failed':
      return <IconCircleX {...iconProps} className="status-icon status-failed" />;
    case 'migrating':
      return <IconLoader2 {...iconProps} className="status-icon status-migrating animate-spin" />;
    case 'cancelled':
      return <IconCircleMinus {...iconProps} className="status-icon" />;
    default:
      return <IconCircleDashed {...iconProps} className="status-icon" />;
  }
};

const getItemStatusText = (item) => {
  switch (item.status) {
    case 'done':
      return 'Converted';
    case 'failed':
      return 'Failed, restored';
    case 'cancelled':
      return 'Cancelled';
    case 'migrating':
      return item.phase ? `${PHASE_LABELS[item.phase] || item.phase} ${item.current}/${item.total}` : 'Preparing…';
    default:
      return 'Waiting';
  }
};

const MAX_ERROR_FILES = 5;

const ItemError = ({ item }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [summary, ...fileLines] = item.error.split('\n');
  const hiddenCount = fileLines.length - MAX_ERROR_FILES;
  const shownLines = isExpanded || hiddenCount <= 0 ? fileLines : fileLines.slice(0, MAX_ERROR_FILES);

  return (
    <>
      <span className={`row-error ${item.status === 'failed' ? '' : 'row-warning'}`.trim()} data-testid="bulk-migrate-row-error">
        {[summary, ...shownLines].join('\n')}
      </span>
      {hiddenCount > 0 && (
        <button
          type="button"
          className="row-error-toggle text-link hover:underline"
          onClick={() => setIsExpanded(!isExpanded)}
          data-testid="bulk-migrate-row-error-toggle"
        >
          {isExpanded ? 'Show less' : `Show ${hiddenCount} more`}
        </button>
      )}
    </>
  );
};

const ItemRow = ({ item }) => (
  <ListGroup.Item
    leading={<ItemStatusIcon status={item.status} />}
    actions={(
      <span className={`row-meta ${item.status === 'failed' ? 'row-meta-failed' : ''}`.trim()}>
        {getItemStatusText(item)}
      </span>
    )}
    disabled={item.status === 'pending'}
    data-testid="bulk-migrate-row"
    data-collection-name={item.collectionName}
    data-status={item.status}
  >
    <span className="row-name truncate">{item.collectionName}</span>
    {item.error ? (
      <ItemError item={item} />
    ) : (
      <span className="row-path truncate">{item.collectionPathname}</span>
    )}
  </ListGroup.Item>
);

const ProgressStep = ({ items, progress }) => {
  const { isRunning, failedCount, overallPercent, summary } = progress;

  return (
    <StyledWrapper>
      <p className="mb-2 font-medium" data-testid="bulk-migrate-summary">{summary}</p>
      {isRunning && (
        <div
          className="migration-progress-track mb-3"
          role="progressbar"
          aria-valuenow={overallPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={summary}
        >
          <div className="migration-progress-fill" style={{ width: `${overallPercent}%` }} />
        </div>
      )}
      <ListGroup
        items={items}
        getKey={(item) => item.collectionUid}
        renderItem={(item) => <ItemRow item={item} />}
        maxWidth="100%"
      />
      {isRunning && (
        <p className="mt-2 text-xs text-muted">
          Cancelling restores the collection in progress. Collections already converted stay converted.
        </p>
      )}
      {!isRunning && failedCount > 0 && (
        <p className="mt-2 text-xs text-muted" data-testid="bulk-migrate-failure-hint">
          Failed collections were restored to their original <code>.bru</code> files.
        </p>
      )}
    </StyledWrapper>
  );
};

export default ProgressStep;
