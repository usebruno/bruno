import React, { useCallback, useRef, useState } from 'react';
import { IconChevronDown } from '@tabler/icons';
import { useTheme } from 'providers/Theme';
import useOnClickOutside from 'hooks/useOnClickOutside';
import SingleLineEditor from 'components/SingleLineEditor';
import DataTypeSelector from 'components/DataTypeSelector';
import VarValueCell from 'components/VarValueCell';
import MenuDropdown from 'ui/MenuDropdown';
import { AUTOCOMPLETE_TRIGGER } from 'utils/common/constants';
import { inferDataTypeFromText } from 'utils/variables';
import { SCOPE_ICONS } from '../constants';
import { focusAtEnd, isInsideFloatingMenu } from '../utils';
import StyledWrapper from './StyledWrapper';

const DefineVariableEditor = ({ name, collection, item, addToScopes, onDefine }) => {
  const { displayedTheme } = useTheme();
  const containerRef = useRef(null);
  const editorRef = useRef(null);
  const [text, setText] = useState('');
  const [chosenDataType, setDataType] = useState(null);
  const dataType = chosenDataType ?? inferDataTypeFromText(text);
  const [chosenScopeType, setScopeType] = useState(() => addToScopes.find((scope) => scope.enabled)?.type);
  const chosenScope = addToScopes.find((scope) => scope.type === chosenScopeType);
  const selectedScope = chosenScope?.enabled ? chosenScope : addToScopes.find((scope) => scope.enabled);
  const scopeType = selectedScope?.type;
  const ScopeIcon = SCOPE_ICONS[scopeType];

  const commit = () => {
    if (!text.trim() || !selectedScope) return;
    onDefine(name, text, scopeType, dataType);
  };

  useOnClickOutside(containerRef, (event) => {
    if (!isInsideFloatingMenu(event.target)) commit();
  }, text.trim() !== '');

  const scopeItems = addToScopes.map((scope) => {
    const Icon = SCOPE_ICONS[scope.type];
    return {
      id: scope.type,
      label: scope.label,
      leftSection: <Icon size={14} strokeWidth={1.5} />,
      disabled: !scope.enabled,
      testId: `variables-sidebar-add-to-${scope.type}`,
      onClick: () => {
        setScopeType(scope.type);
        focusAtEnd(editorRef.current?.editor);
      }
    };
  });

  const handleKeyDown = useCallback((event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setText('');
      setDataType(null);
      editorRef.current?.editor?.getInputField().blur();
    }
  }, []);

  return (
    <StyledWrapper ref={containerRef} onKeyDown={handleKeyDown} data-testid="variables-sidebar-define-editor">
      <div className="define-input">
        <VarValueCell
          editor={(
            <SingleLineEditor
              ref={editorRef}
              theme={displayedTheme}
              collection={collection}
              item={item}
              name={`variables-sidebar.define.${name}`}
              value={text}
              placeholder="Value"
              onChange={setText}
              onRun={commit}
              onSave={commit}
              variableAutocomplete={AUTOCOMPLETE_TRIGGER.DOUBLE_BRACE}
            />
          )}
          renderTypeSelector={({ compact }) => (
            <DataTypeSelector
              compact={compact}
              variable={{ uid: `define-${name}`, value: text, dataType }}
              onChange={(fields) => {
                setDataType(fields.dataType || 'string');
                focusAtEnd(editorRef.current?.editor);
              }}
            />
          )}
        />
      </div>
      <MenuDropdown
        items={scopeItems}
        header={<div className="add-to-label">Add to</div>}
        selectedItemId={scopeType}
        showTickMark
        placement="bottom-end"
        appendTo={() => document.body}
        data-testid="variables-sidebar-add-to"
      >
        <button
          type="button"
          className="scope-trigger"
          title={selectedScope ? `Add to ${selectedScope.label}` : 'Choose where to add it'}
          aria-label={selectedScope ? `Add to ${selectedScope.label}` : 'Choose where to add it'}
        >
          {ScopeIcon && <ScopeIcon size={14} strokeWidth={1.5} className="scope-icon" />}
          <IconChevronDown size={12} strokeWidth={1.5} />
        </button>
      </MenuDropdown>
    </StyledWrapper>
  );
};

export default DefineVariableEditor;
