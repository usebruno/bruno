import React, { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { IconInfoCircle } from '@tabler/icons';
import Tooltip from 'ui/Tooltip';
import FormField from 'ui/patterns/FormField';
import StyledWrapper from './StyledWrapper';

const InheritableSettingsInput = ({
  id,
  label,
  description,
  value,
  inheritedValue,
  inheritedPlaceholder,
  sourceName,
  onSourceClick,
  sourceLinkLabel,
  isInherited,
  onValueChange,
  onOverride,
  onInherit,
  onKeyDown,
  overrideLabel,
  inheritLabel,
  inheritTooltip
}) => {
  const inputRef = useRef(null);
  const [isSourceHovered, setIsSourceHovered] = useState(false);
  const [isSourceFocused, setIsSourceFocused] = useState(false);
  const descriptionId = description ? `${id}-description` : undefined;
  const statusId = `${id}-status`;

  const handleChange = (e) => {
    const next = e.target.value;
    if (next === '') {
      onValueChange(0);
    } else if (/^\d+$/.test(next)) {
      onValueChange(parseInt(next, 10));
    }
  };

  const handleSourceBlur = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsSourceFocused(false);
    }
  };

  const handleSourceKeyDown = (e) => {
    if (e.key === 'Escape' && (isSourceHovered || isSourceFocused)) {
      e.stopPropagation();
      setIsSourceHovered(false);
      setIsSourceFocused(false);
    }
  };

  const handleOverride = () => {
    flushSync(() => onOverride());
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  return (
    <StyledWrapper>
      <FormField
        layout="inline"
        label={label}
        description={description}
        htmlFor={id}
        descriptionId={descriptionId}
        controlWidth="max-content"
      >
        <div className="inheritable-control">
          <input
            ref={inputRef}
            id={id}
            type="text"
            inputMode="numeric"
            className="settings-text-input inheritable-input block px-2 py-1 w-24 h-[34px]"
            aria-describedby={[descriptionId, isInherited ? statusId : null].filter(Boolean).join(' ') || undefined}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck="false"
            disabled={isInherited}
            placeholder={isInherited ? (inheritedPlaceholder ?? String(inheritedValue)) : undefined}
            value={isInherited ? '' : String(value)}
            onChange={handleChange}
            onKeyDown={onKeyDown}
            data-testid={`${id}-input`}
          />
          <div className="inheritable-status">
            {isInherited ? (
              <>
                <button
                  type="button"
                  className="inheritable-link"
                  onClick={handleOverride}
                  aria-label={overrideLabel}
                  data-testid={`${id}-override`}
                >
                  Override
                </button>
                <span
                  className="inheritable-info"
                  onFocus={() => setIsSourceFocused(true)}
                  onBlur={handleSourceBlur}
                  onKeyDown={handleSourceKeyDown}
                >
                  <button
                    id={statusId}
                    type="button"
                    className="inheritable-info-button"
                    onClick={() => setIsSourceFocused(true)}
                    data-testid={`${id}-inherited`}
                  >
                    <IconInfoCircle size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span className="sr-only">Inherited from {sourceName}</span>
                  </button>
                  <Tooltip
                    anchorId={statusId}
                    place="bottom"
                    clickable
                    portal={false}
                    delayShow={0}
                    isOpen={isSourceHovered || isSourceFocused}
                    setIsOpen={setIsSourceHovered}
                    content={(
                      <>
                        Inherited from{' '}
                        <button
                          type="button"
                          className="inheritable-source"
                          onClick={onSourceClick}
                          aria-label={sourceLinkLabel}
                          data-testid={`${id}-source`}
                        >
                          {sourceName}
                        </button>
                      </>
                    )}
                  />
                </span>
              </>
            ) : (
              <>
                <button
                  id={`${id}-inherit`}
                  type="button"
                  className="inheritable-link"
                  onClick={onInherit}
                  aria-label={inheritLabel}
                  data-testid={`${id}-inherit`}
                >
                  Inherit
                </button>
                {inheritTooltip && (
                  <Tooltip anchorId={`${id}-inherit`} place="right" content={inheritTooltip} />
                )}
              </>
            )}
          </div>
        </div>
      </FormField>
    </StyledWrapper>
  );
};

export default InheritableSettingsInput;
