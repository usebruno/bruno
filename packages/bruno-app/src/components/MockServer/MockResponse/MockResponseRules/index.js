import React, { useEffect, useMemo, useRef } from 'react';
import { IconExternalLink, IconFilter, IconPlus } from '@tabler/icons';
import EditableTable from 'components/EditableTable';
import Button from 'ui/Button';
import AssertionOperator from 'components/RequestPane/Assertions/AssertionOperator';
import { isUnaryAssertionOperator } from 'utils/assertions';
import { uuid } from 'utils/common';
import StyledWrapper from './StyledWrapper';

const TARGET_OPTIONS = [
  { value: 'header', label: 'Header' },
  { value: 'query', label: 'Query' },
  { value: 'body', label: 'Body' },
  { value: 'path', label: 'Path' }
];

const toAssertionOperator = (value) => {
  if (!value || value === 'equals') {
    return 'eq';
  }
  if (value === 'not_equals' || value === 'notEquals') {
    return 'neq';
  }
  if (value === 'regex') {
    return 'matches';
  }
  return value;
};

const MOCK_ONLY_OPERATORS = ['isNotNull'];

const DEFAULT_CONDITION = {
  target: 'header',
  key: '',
  operator: 'eq',
  value: ''
};

const RULES_DOCS_URL = 'https://docs.usebruno.com/mock-servers/run-mock-server#rules';

const KEY_PLACEHOLDERS = {
  body: '$.user.type',
  query: 'page',
  header: 'x-api-key'
};

const getPathRuleKeyError = (row, pathParamNames) => {
  if (row.target !== 'path' || !row.key || pathParamNames.includes(row.key)) {
    return null;
  }

  return `The URL has no :${row.key} path param, so this rule always sees it as undefined.`;
};

const PathParamKeySelect = ({ value, pathParamNames, disabled, onChange }) => {
  const isMissingFromUrl = Boolean(value) && !pathParamNames.includes(value);

  return (
    <select
      value={value || ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      aria-label="Path param"
      className="path-param-select"
      data-testid="mock-response-rule-path-param-select"
    >
      <option value="" disabled>
        {pathParamNames.length ? 'Select path param' : 'No path params in URL'}
      </option>
      {pathParamNames.map((name) => (
        <option key={name} value={name}>{name}</option>
      ))}
      {isMissingFromUrl ? <option value={value}>{value}</option> : null}
    </select>
  );
};

const MockResponseRules = ({ rules, pathParamNames, editMode, onChange, onAddRule }) => {
  const conditions = rules?.conditions || [];
  const operator = rules?.operator === 'OR' ? 'OR' : 'AND';
  const rowUidsRef = useRef([]);
  const wrapperRef = useRef(null);
  const focusAddRowPendingRef = useRef(false);

  const handleAddRule = () => {
    focusAddRowPendingRef.current = true;
    onAddRule();
  };

  useEffect(() => {
    if (!editMode || !focusAddRowPendingRef.current) {
      return;
    }

    focusAddRowPendingRef.current = false;

    let attempts = 0;
    const interval = setInterval(() => {
      attempts += 1;
      const keyInput = wrapperRef.current
        ?.querySelector('tbody tr:last-child [data-testid="column-key"] input');

      if (keyInput) {
        keyInput.focus();
        clearInterval(interval);
      } else if (attempts >= 20) {
        clearInterval(interval);
      }
    }, 25);

    return () => clearInterval(interval);
  }, [editMode]);

  const rows = useMemo(() => conditions.map((condition, index) => {
    if (condition.uid) {
      return condition;
    }

    rowUidsRef.current[index] = rowUidsRef.current[index] || uuid();
    return { ...condition, uid: rowUidsRef.current[index] };
  }), [conditions]);

  const handleRowsChange = (updatedRows) => {
    onChange({
      operator,
      conditions: updatedRows.map((row) => ({
        uid: row.uid,
        target: row.target || DEFAULT_CONDITION.target,
        key: row.key || '',
        operator: row.operator || DEFAULT_CONDITION.operator,
        value: row.value || ''
      }))
    });
  };

  const columns = [
    {
      key: 'target',
      name: 'Target',
      width: '20%',
      render: ({ value, onChange: onCellChange }) => (
        <select
          value={value || DEFAULT_CONDITION.target}
          disabled={!editMode}
          onChange={(event) => onCellChange(event.target.value)}
          aria-label="Rule target"
        >
          {TARGET_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      )
    },
    {
      key: 'key',
      name: 'Key',
      isKeyField: true,
      width: '27%',
      readOnly: !editMode,
      placeholder: KEY_PLACEHOLDERS.header,
      render: ({ row, value, onChange: onCellChange }) => (
        row.target === 'path' ? (
          <PathParamKeySelect
            value={value}
            pathParamNames={pathParamNames}
            disabled={!editMode}
            onChange={onCellChange}
          />
        ) : (
          <input
            type="text"
            autoComplete="off"
            spellCheck="false"
            className="mousetrap"
            value={value || ''}
            readOnly={!editMode}
            placeholder={KEY_PLACEHOLDERS[row.target] || KEY_PLACEHOLDERS.header}
            onChange={(event) => onCellChange(event.target.value)}
          />
        )
      )
    },
    {
      key: 'operator',
      name: 'Operator',
      width: '22%',
      render: ({ value, onChange: onCellChange }) => (
        <AssertionOperator
          operator={toAssertionOperator(value)}
          disabled={!editMode}
          onChange={onCellChange}
          extraOperators={MOCK_ONLY_OPERATORS}
          ariaLabel="Rule operator"
        />
      )
    },
    {
      key: 'value',
      name: 'Value',
      width: '31%',
      readOnly: !editMode,
      placeholder: 'Value',
      render: ({ row, value, onChange: onCellChange }) => {
        const ignoresValue = isUnaryAssertionOperator(row.operator) || MOCK_ONLY_OPERATORS.includes(row.operator);

        return (
          <input
            type="text"
            autoComplete="off"
            spellCheck="false"
            className="mousetrap"
            value={ignoresValue ? '' : (value || '')}
            readOnly={!editMode}
            disabled={ignoresValue}
            placeholder={ignoresValue ? '' : 'Value'}
            onChange={(event) => onCellChange(event.target.value)}
          />
        );
      }
    }
  ];

  if (rows.length === 0 && !editMode) {
    return (
      <StyledWrapper ref={wrapperRef}>
        <div className="rules-empty-state" data-testid="mock-response-rules-empty">
          <IconFilter size={28} strokeWidth={1.25} />
          <div className="rules-empty-title">No rules yet</div>
          <div className="rules-empty-hint">
            Every request to this route gets this response. Add rules to return it only when the
            request's headers, query params, path params or body match.
          </div>
          <div className="flex items-center gap-2 mt-2">
            <Button
              size="sm"
              icon={<IconPlus size={14} strokeWidth={1.75} />}
              onClick={handleAddRule}
              data-testid="mock-response-add-rule-btn"
            >
              Add Rule
            </Button>
            <Button
              size="sm"
              variant="outline"
              color="secondary"
              icon={<IconExternalLink size={14} strokeWidth={1.75} />}
              iconPosition="right"
              onClick={() => window.ipcRenderer.openExternal(RULES_DOCS_URL)}
              data-testid="mock-response-rules-learn-more"
            >
              Learn more
            </Button>
          </div>
        </div>
      </StyledWrapper>
    );
  }

  return (
    <StyledWrapper ref={wrapperRef}>
      <div className="flex items-center justify-between mb-3 text-xs">
        <div className="flex items-center gap-2">
          <label htmlFor="mock-response-rule-operator" className="font-medium">Match</label>
          <select
            id="mock-response-rule-operator"
            className="rule-operator"
            value={operator}
            disabled={!editMode}
            onChange={(event) => onChange({ operator: event.target.value, conditions })}
          >
            <option value="AND">All rules (AND)</option>
            <option value="OR">Any rule (OR)</option>
          </select>
        </div>
        {!editMode ? (
          <Button
            size="sm"
            color="secondary"
            icon={<IconPlus size={14} strokeWidth={1.75} />}
            onClick={handleAddRule}
            data-testid="mock-response-add-rule-btn"
          >
            Add Rule
          </Button>
        ) : null}
      </div>

      <EditableTable
        tableId="mock-response-rules"
        columns={columns}
        rows={rows}
        onChange={handleRowsChange}
        defaultRow={DEFAULT_CONDITION}
        showCheckbox={false}
        showAddRow={editMode}
        showDelete={editMode}
        getRowError={(row, _rowIndex, columnKey) => (
          columnKey === 'key' ? getPathRuleKeyError(row, pathParamNames) : null
        )}
        testId="mock-response-rules-table"
      />
    </StyledWrapper>
  );
};

export default MockResponseRules;
