import { useState } from 'react';
import kebabCase from 'lodash/kebabCase';
import { IconX, IconTag, IconChevronRight, IconChevronDown } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';
import SingleLineEditor from 'components/SingleLineEditor/index';
import Tooltip from 'ui/Tooltip';
import { useTheme } from 'providers/Theme/index';
import { usePersistedState } from 'hooks/usePersistedState';
import { AUTOCOMPLETE_TRIGGER } from 'utils/common/constants';

const TagList = ({ tagsHintList = [], handleAddTag, tags, handleRemoveTag, onSave, handleValidation, collectionFormat, inheritedTags = [], onInheritedTagClick }) => {
  const { displayedTheme } = useTheme();
  const isBruFormat = collectionFormat === 'bru';
  const tagNameRegex = isBruFormat ? /^[\p{L}\p{N}_-]+$/u : /^[\p{L}\p{N}_-](?:[\p{L}\p{N}_\s-]*[\p{L}\p{N}_-])?$/u;
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [showInheritedTags, setShowInheritedTags] = usePersistedState({ key: 'inherited-tags-expanded', default: false });

  const handleInputChange = (value) => {
    setError('');
    setText(value);
  };

  const handleKeyDown = (e) => {
    if (!text.trim()) {
      return;
    }
    if (!tagNameRegex.test(text)) {
      setError(isBruFormat
        ? 'Tags in BRU format must only contain letters, numbers, "-", "_".'
        : 'Tags must only contain letters, numbers, spaces, "-", "_"'
      );
      return;
    }
    if (tags.includes(text)) {
      setError(`Tag "${text}" already exists`);
      return;
    }
    const inherited = inheritedTags.find(({ tag }) => tag === text);
    if (inherited) {
      setError(`Tag "${text}" is already inherited from folder "${inherited.folder.name}"`);
      return;
    }
    if (handleValidation) {
      const error = handleValidation(text);
      if (error) {
        setError(error);
        return;
      }
    }
    handleAddTag(text);
    setText('');
  };

  return (
    <StyledWrapper className="flex flex-wrap flex-col gap-2">
      <SingleLineEditor
        className="border border-gray-500/50 px-2"
        enableBrunoVarInfo={false}
        value={text}
        placeholder="e.g. Production ready"
        autocomplete={tagsHintList}
        showHintsOnClick={true}
        showHintsFor={[]}
        theme={displayedTheme}
        onChange={handleInputChange}
        onRun={handleKeyDown}
        onSave={onSave}
        data-testid="tag-input"
        variableAutocomplete={AUTOCOMPLETE_TRIGGER.DOUBLE_BRACE}
      />
      {error && <span className="text-xs text-red-500" data-testid="tag-error">{error}</span>}
      <ul className="flex flex-wrap gap-1">
        {tags && tags.length
          ? tags.map((_tag) => (
              <li key={_tag}>
                <button
                  className="tag-item"
                  type="button"
                  data-testid={`tag-${kebabCase(_tag)}`}
                >
                  <IconTag size={12} className="tag-icon" aria-hidden="true" />
                  <span className="tag-text" title={_tag}>
                    {_tag}
                  </span>
                  <span className="tag-remove" title="Remove tag" onClick={() => handleRemoveTag(_tag)}>
                    <IconX size={12} strokeWidth={2} aria-hidden="true" />
                  </span>
                </button>
              </li>
            ))
          : null}
      </ul>
      {inheritedTags.length > 0 && (
        <div className="inherited-tags">
          <button
            type="button"
            className="inherited-toggle"
            onClick={() => setShowInheritedTags((shown) => !shown)}
            aria-expanded={showInheritedTags}
            data-testid="inherited-tags-toggle"
          >
            {showInheritedTags ? (
              <IconChevronDown size={14} strokeWidth={2} aria-hidden="true" />
            ) : (
              <IconChevronRight size={14} strokeWidth={2} aria-hidden="true" />
            )}
            <span>
              Inherited tags ({inheritedTags.length})
            </span>
          </button>
          {showInheritedTags && (
            <ul className="flex flex-wrap gap-1" data-testid="inherited-tag-list">
              {inheritedTags.map(({ tag, folder }, index) => (
                <li key={`inherited-${tag}`}>
                  <Tooltip
                    content={`Inherited from folder "${folder.name}"`}
                    data-testid="inherited-tag"
                  >
                    <button
                      type="button"
                      className="tag-item inherited"
                      onClick={() => onInheritedTagClick(folder)}
                    >
                      <IconTag size={12} className="tag-icon" aria-hidden="true" />
                      <span className="tag-text">{tag}</span>
                    </button>
                  </Tooltip>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </StyledWrapper>
  );
};

export default TagList;
