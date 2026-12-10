import React, { useState } from 'react';
import { IconChevronDown } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';

const integer = (value) => (value === null || value === undefined ? '–' : Math.round(value).toLocaleString());
const decimal = (value) => (value === null || value === undefined ? '–' : value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

const COLUMNS = [
  { key: 'count', label: 'Total requests', value: (row) => integer(row.count) },
  { key: 'rps', label: 'Requests/s', value: (row) => decimal(row.rps) },
  { key: 'errorRate', label: 'Error %', value: (row) => decimal((row.errorRate || 0) * 100), cellClass: (row) => (row.errorRate > 0 ? 'cell-error' : '') },
  { key: 'failureRate', label: 'Failure %', value: (row) => decimal((row.failureRate || 0) * 100), cellClass: (row) => (row.failureRate > 0 ? 'text-fail' : 'text-pass') },
  { key: 'mean', label: 'Resp. time (Avg. ms)', value: (row) => integer(row.latency?.mean) },
  { key: 'min', label: 'Min (ms)', value: (row) => integer(row.latency?.min) },
  { key: 'max', label: 'Max (ms)', value: (row) => integer(row.latency?.max) },
  { key: 'p90', label: 'P90', value: (row) => integer(row.latency?.p90) },
  { key: 'p95', label: 'P95', value: (row) => integer(row.latency?.p95) },
  { key: 'p99', label: 'P99', value: (row) => integer(row.latency?.p99) }
];

/**
 * One row per request in run order: volume, error and failure rates, and
 * response times. Updates live during the run.
 */
// Columns a group subtotal can show exactly; percentiles can't be combined across requests.
const SUBTOTAL_KEYS = new Set(['count', 'rps', 'errorRate', 'failureRate', 'mean', 'min', 'max']);

// With user groups, rows come in sections with a subtotal row per group.
const groupSections = (rows) => {
  if (!rows.some((row) => row.group)) return [{ group: null, rows }];
  const sections = [];
  rows.forEach((row) => {
    let section = sections.find((entry) => entry.group === row.group);
    if (!section) {
      section = { group: row.group, rows: [] };
      sections.push(section);
    }
    section.rows.push(row);
  });
  return sections.map((section) => {
    const count = section.rows.reduce((sum, row) => sum + (row.count || 0), 0);
    const weighted = (pick) => (count ? section.rows.reduce((sum, row) => sum + (pick(row) || 0) * (row.count || 0), 0) / count : 0);
    const mins = section.rows.map((row) => row.latency?.min).filter((value) => value !== null && value !== undefined);
    const maxes = section.rows.map((row) => row.latency?.max).filter((value) => value !== null && value !== undefined);
    return {
      ...section,
      subtotal: {
        count,
        rps: section.rows.reduce((sum, row) => sum + (row.rps || 0), 0),
        errorRate: weighted((row) => row.errorRate),
        failureRate: weighted((row) => row.failureRate),
        latency: { mean: weighted((row) => row.latency?.mean), min: mins.length ? Math.min(...mins) : null, max: maxes.length ? Math.max(...maxes) : null }
      }
    };
  });
};

const RequestTable = ({ rows }) => {
  const [hidden, setHidden] = useState([]);
  if (!rows?.length) return null;
  const columns = COLUMNS.filter((column) => !hidden.includes(column.key));
  const sections = groupSections(rows);
  const toggle = (key) => setHidden((current) => (current.includes(key) ? current.filter((value) => value !== key) : [...current, key]));
  const columnItems = COLUMNS.map((column) => ({
    id: column.key,
    label: column.label,
    rightSection: hidden.includes(column.key) ? null : <span className="ml-auto">✓</span>,
    onClick: () => toggle(column.key)
  }));

  return (
    <div className="request-table-card" data-testid="load-test-request-table">
      <div className="flex items-center justify-between mb-2">
        <div className="font-medium">Performance details for total duration</div>
        <MenuDropdown items={columnItems} placement="bottom-end" showTickMark={false} data-testid="load-test-columns">
          <button type="button" className="select-menu-inline columns-button" data-testid="load-test-columns-trigger">
            Columns <IconChevronDown size={14} strokeWidth={1.5} />
          </button>
        </MenuDropdown>
      </div>
      <div className="request-table-wrapper">
        <table className="request-table">
          <thead>
            <tr>
              <th>Request</th>
              {columns.map((column) => <th key={column.key}>{column.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {sections.map((section) => (
              <React.Fragment key={section.group || 'all'}>
                {section.group && (
                  <tr className="group-row" data-testid={`load-test-group-row-${section.group}`}>
                    <td className="request-cell font-medium">{section.group}</td>
                    {columns.map((column) => (
                      <td key={column.key} className={column.cellClass ? column.cellClass(section.subtotal) : ''}>
                        {SUBTOTAL_KEYS.has(column.key) ? column.value(section.subtotal) : ''}
                      </td>
                    ))}
                  </tr>
                )}
                {section.rows.map((row) => (
                  <tr key={row.name} className={section.group ? 'in-group' : ''} data-testid={`load-test-request-row-${row.name}`}>
                    <td className="request-cell">
                      {row.method && <span className={`method method-${row.method.toLowerCase()}`}>{row.method}</span>}
                      <span>{section.group && row.name.startsWith(`${section.group} · `) ? row.name.slice(section.group.length + 3) : row.name}</span>
                    </td>
                    {columns.map((column) => (
                      <td key={column.key} className={column.cellClass ? column.cellClass(row) : ''} data-testid={`load-test-cell-${column.key}`}>
                        {column.value(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default RequestTable;
