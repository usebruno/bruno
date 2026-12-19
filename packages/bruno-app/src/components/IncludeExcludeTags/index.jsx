import React from 'react';
import TagPicker from 'components/TagPicker';
import StyledWrapper from './StyledWrapper';

const IncludeExcludeTags = ({
  tags = { include: [], exclude: [] },
  availableTags = [],
  allowMultiple = false,
  onChange,
  dataTestId,
  className = ''
}) => {
  const include = tags.include || [];
  const exclude = tags.exclude || [];
  const tagsHintList = availableTags.filter((tag) => !exclude.includes(tag) && !include.includes(tag));

  const handleValidation = (tag) => {
    const trimmedTag = tag.trim();
    if (!availableTags.includes(trimmedTag)) {
      return 'Tag does not exist';
    }
    if (include.includes(trimmedTag)) {
      return 'Tag is already in the include list';
    }
    if (exclude.includes(trimmedTag)) {
      return 'Tag is already in the exclude list';
    }
  };

  const handleAddTags = (newTags, to) => {
    onChange({ include, exclude, [to]: [...tags[to], ...newTags].sort() });
  };

  const handleRemoveTag = (tag, from) => {
    const trimmedTag = tag.trim();
    if (!trimmedTag) return;
    if (!tags[from].includes(trimmedTag)) return;
    onChange({ include, exclude, [from]: tags[from].filter((existing) => existing !== trimmedTag) });
  };

  return (
    <StyledWrapper className={className} data-testid={dataTestId}>
      <div className="tags-columns">
        <div className="tags-column" data-testid="include-tags">
          <span className="tags-label">Include Tags</span>
          <TagPicker
            tags={include}
            tagsHintList={tagsHintList}
            handleAddTag={(tag) => handleAddTags([tag], 'include')}
            handleAddTags={allowMultiple ? (values) => handleAddTags(values, 'include') : undefined}
            handleRemoveTag={(tag) => handleRemoveTag(tag, 'include')}
            handleValidation={handleValidation}
            ariaLabel="Include Tags"
            placeholder={allowMultiple ? 'e.g. smoke, api' : 'e.g. Production ready'}
          />
        </div>
        <div className="tags-column" data-testid="exclude-tags">
          <span className="tags-label">Exclude Tags</span>
          <TagPicker
            tags={exclude}
            tagsHintList={tagsHintList}
            handleAddTag={(tag) => handleAddTags([tag], 'exclude')}
            handleAddTags={allowMultiple ? (values) => handleAddTags(values, 'exclude') : undefined}
            handleRemoveTag={(tag) => handleRemoveTag(tag, 'exclude')}
            handleValidation={handleValidation}
            ariaLabel="Exclude Tags"
            placeholder={allowMultiple ? 'e.g. wip, slow' : 'e.g. Work in progress'}
          />
        </div>
      </div>
    </StyledWrapper>
  );
};

export default IncludeExcludeTags;
