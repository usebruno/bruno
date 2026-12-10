import React, { useEffect, useRef, useState } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { IconGripVertical, IconCheck, IconX } from '@tabler/icons';
import Button from 'ui/Button/index';
import SelectMenu from '../SelectMenu';
import RunnerStyles from './RunnerStyles';

const ROW_TYPE = 'load-test-request-item';

// Same labels and colour classes as the Runner.
const getMethodInfo = (item) => {
  if (item.type === 'graphql-request') return { methodText: 'GQL', methodClass: 'method-gql' };
  const method = item.request?.method || '';
  return {
    methodText: method.length > 5 ? method.substring(0, 3).toUpperCase() : method.toUpperCase(),
    methodClass: `method-${method.toLowerCase()}`
  };
};

// One request row, built like the Runner's: drag handle, checkbox, method, name and folder.
const RequestItem = ({ item, index, isSelected, disabled, onToggle, onMove }) => {
  const ref = useRef(null);
  const [dropType, setDropType] = useState(null);

  const determineDropType = (monitor) => {
    const bounds = ref.current?.getBoundingClientRect();
    const offset = monitor.getClientOffset();
    if (!bounds || !offset) return null;
    return offset.y - bounds.top < bounds.height / 2 ? 'above' : 'below';
  };

  const [{ isDragging }, drag, preview] = useDrag({
    type: ROW_TYPE,
    item: { uid: item.uid, index },
    canDrag: !disabled,
    collect: (monitor) => ({ isDragging: monitor.isDragging() })
  });

  const [{ isOver, canDrop }, drop] = useDrop({
    accept: ROW_TYPE,
    canDrop: () => !disabled,
    hover: (dragged, monitor) => setDropType(dragged.uid === item.uid ? null : determineDropType(monitor)),
    drop: (dragged, monitor) => {
      if (dragged.uid === item.uid) return;
      let target = determineDropType(monitor) === 'below' ? index + 1 : index;
      if (dragged.index < target) target -= 1;
      onMove(dragged.uid, target);
      setDropType(null);
    },
    collect: (monitor) => ({ isOver: monitor.isOver(), canDrop: monitor.canDrop() })
  });

  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, []);

  useEffect(() => {
    if (!isOver) setDropType(null);
  }, [isOver]);

  drag(drop(ref));
  const { methodText, methodClass } = getMethodInfo(item);
  const classes = [
    'request-item',
    isDragging ? 'is-dragging' : '',
    isSelected ? 'is-selected' : '',
    isOver && canDrop && dropType === 'above' ? 'drop-target-above' : '',
    isOver && canDrop && dropType === 'below' ? 'drop-target-below' : ''
  ].filter(Boolean).join(' ');

  return (
    <div ref={ref} className={classes} data-testid={`load-test-row-${item.uid}`}>
      <div className="drag-handle">
        <IconGripVertical size={16} strokeWidth={1.5} />
      </div>
      <div
        className="checkbox-container"
        role="checkbox"
        aria-checked={isSelected}
        aria-label={`Include ${item.name}`}
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && onToggle(item.uid)}
        onKeyDown={(event) => {
          if (!disabled && (event.key === ' ' || event.key === 'Enter')) {
            event.preventDefault();
            onToggle(item.uid);
          }
        }}
        data-testid={`load-test-request-${item.uid}`}
      >
        <div className="checkbox">
          {isSelected && <IconCheck className="checkbox-icon" size={12} strokeWidth={3} />}
        </div>
      </div>
      <div className={`method ${methodClass}`}>{methodText}</div>
      <div className="request-name">
        <span>{item.name}</span>
        {item.folderPath && <span className="folder-path">{item.folderPath}</span>}
      </div>
    </div>
  );
};

// Setup or teardown requests, run in the order listed.
const ExtraRequests = ({ title, kind, uids, requests, disabled, onChange }) => {
  const byUid = new Map(requests.map((item) => [item.uid, item]));
  const chosen = uids.map((uid) => byUid.get(uid)).filter(Boolean);
  if (!chosen.length) return null;
  return (
    <div className="extra-requests" data-testid={`load-test-${kind}`}>
      <div className="extra-title">{title}</div>
      {chosen.map((item) => {
        const { methodText, methodClass } = getMethodInfo(item);
        return (
          <div key={item.uid} className="extra-row">
            <span className={`method ${methodClass}`}>{methodText}</span>
            <span className="request-name">{item.name}</span>
            <button type="button" disabled={disabled} onClick={() => onChange(uids.filter((uid) => uid !== item.uid))} aria-label={`Remove ${item.name} from ${kind}`}>
              <IconX size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
};

// "+ Setup" / "+ Teardown": a searchable menu of the collection's requests.
const AddRequestMenu = ({ label, testId, requests, excludedUids, disabled, onAdd }) => {
  const options = requests
    .filter((item) => !excludedUids.includes(item.uid))
    .map((item) => ({ value: item.uid, label: item.folderPath ? `${item.folderPath} / ${item.name}` : item.name }));
  return (
    <SelectMenu
      variant="inline"
      searchable
      placement="bottom-end"
      value={null}
      options={options}
      disabled={disabled || !options.length}
      onChange={onAdd}
      testId={testId}
      placeholder={`+ ${label}`}
      ariaLabel={`Add a ${label.toLowerCase()} request`}
    />
  );
};

/**
 * Which requests each virtual user runs and in what order, built like the
 * Runner's request list (drag to reorder, select all, reset), plus optional
 * setup and teardown requests. Reordering never changes the collection.
 */
const RunOrderPanel = ({
  requests,
  excludedUids,
  disabled,
  onToggle,
  onToggleAll,
  onMove,
  onReset,
  setupUids,
  teardownUids,
  setupScope,
  onChangeSetup,
  onChangeTeardown,
  onChangeSetupScope
}) => {
  const selectedCount = requests.filter((item) => !excludedUids.includes(item.uid)).length;
  const allSelected = selectedCount === requests.length && requests.length > 0;

  return (
    <div className="run-order flex flex-col gap-2" data-testid="load-test-run-order">
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium text-sm">Run order</div>
        <div className="flex gap-1 shrink-0">
          <AddRequestMenu label="Setup" testId="load-test-add-setup" requests={requests} excludedUids={setupUids} disabled={disabled} onAdd={(uid) => onChangeSetup([...setupUids, uid])} />
          <AddRequestMenu label="Teardown" testId="load-test-add-teardown" requests={requests} excludedUids={teardownUids} disabled={disabled} onAdd={(uid) => onChangeTeardown([...teardownUids, uid])} />
        </div>
      </div>

      <ExtraRequests title={setupScope === 'user' ? 'Setup (once per user, before its first run)' : 'Setup (once, before the test)'} kind="setup" uids={setupUids} requests={requests} disabled={disabled} onChange={onChangeSetup} />

      <div className="runner-list">
        <RunnerStyles>
          <div className="header">
            <div className="counter" data-testid="load-test-selected-count">{selectedCount} of {requests.length} selected</div>
            <div className="actions">
              <Button variant="ghost" disabled={disabled || !requests.length} onClick={() => onToggleAll(!allSelected)} data-testid="load-test-toggle-all">
                {allSelected ? 'Deselect All' : 'Select All'}
              </Button>
              <Button variant="ghost" disabled={disabled} onClick={onReset} title="Reset selection and order" data-testid="load-test-reset-order">
                Reset
              </Button>
            </div>
          </div>
          <div className="request-list">
            {requests.length === 0 ? (
              <div className="empty-message">No HTTP or GraphQL requests in this collection</div>
            ) : (
              <div className="requests-container">
                {requests.map((item, index) => (
                  <RequestItem
                    key={item.uid}
                    item={item}
                    index={index}
                    isSelected={!excludedUids.includes(item.uid)}
                    disabled={disabled}
                    onToggle={onToggle}
                    onMove={onMove}
                  />
                ))}
              </div>
            )}
          </div>
        </RunnerStyles>
      </div>

      <ExtraRequests title={setupScope === 'user' ? 'Teardown (once per user, after its last run)' : 'Teardown (once, after the test)'} kind="teardown" uids={teardownUids} requests={requests} disabled={disabled} onChange={onChangeTeardown} />

      {(setupUids.length > 0 || teardownUids.length > 0) && (
        <label className="flex items-center gap-2 text-xs">
          <span className="text-muted">Run setup and teardown</span>
          <SelectMenu
            variant="inline"
            value={setupScope}
            disabled={disabled}
            onChange={onChangeSetupScope}
            testId="load-test-setup-scope"
            ariaLabel="Run setup and teardown"
            options={[{ value: 'test', label: 'once per test' }, { value: 'user', label: 'once per virtual user' }]}
          />
        </label>
      )}
    </div>
  );
};

export default RunOrderPanel;
