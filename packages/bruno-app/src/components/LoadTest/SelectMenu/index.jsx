import React, { useState } from 'react';
import { IconChevronDown } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';

/**
 * A select built on MenuDropdown, so load-test settings and chart filters use
 * the app's standard menu. `variant="field"` looks like a form input;
 * `variant="inline"` is plain text with a chevron (chart filters).
 */
const SelectMenu = ({
  value,
  options,
  onChange,
  testId,
  disabled = false,
  searchable = false,
  placeholder = 'Select…',
  variant = 'field',
  placement = 'bottom-start',
  ariaLabel,
  title
}) => {
  const [query, setQuery] = useState('');
  const selected = options.find((option) => option.value === value);
  const visible = searchable && query
    ? options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  const items = visible.map((option) => ({
    id: option.value,
    label: option.label,
    title: option.hint || option.label,
    disabled: option.disabled,
    onClick: () => {
      setQuery('');
      onChange(option.value);
    }
  }));

  const header = searchable ? (
    <input
      className="select-menu-search"
      style={{ width: '100%', padding: '6px 8px', outline: 'none', background: 'transparent', border: 'none', borderBottom: '1px solid rgba(128, 128, 128, 0.25)' }}
      placeholder="Search"
      value={query}
      autoFocus
      onChange={(event) => setQuery(event.target.value)}
      onKeyDown={(event) => event.stopPropagation()}
      aria-label="Search options"
      data-testid={`${testId}-search`}
    />
  ) : null;

  return (
    <MenuDropdown
      items={items.length ? items : [{ id: '__none', type: 'label', label: 'No matches' }]}
      selectedItemId={value}
      placement={placement}
      header={header}
      disabled={disabled}
      onChange={(opened) => {
        if (!opened) setQuery('');
      }}
      data-testid={testId}
    >
      <button
        type="button"
        className={variant === 'inline' ? 'select-menu-inline' : 'textbox select-menu-field'}
        disabled={disabled}
        aria-label={ariaLabel}
        title={title || selected?.hint}
        data-testid={`${testId}-trigger`}
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <IconChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </MenuDropdown>
  );
};

export default SelectMenu;
