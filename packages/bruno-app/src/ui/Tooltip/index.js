import React from 'react';
import useTooltipId from 'hooks/useTooltipId';
import Portal from 'ui/Portal';
import StyledTooltip from './StyledWrapper';

/**
 * @example
 * <Tooltip content="Save" shortcut="Cmd + S"><button>Save</button></Tooltip>
 * <Tooltip anchorId={inputId} content={error} delayShow={0} />
 * <Tooltip variant="rich" clickable content={<a href="#">Learn more</a>} />
 * <Tooltip id="drag-handle" float arrow={false} content="Drag to resize" /> // follows the cursor
 */
const Tooltip = ({
  children,
  content,
  variant = 'default',
  shortcut,
  id,
  anchorId,
  anchorSelect,
  place = 'top',
  width,
  maxWidth,
  offset,
  delayShow = 200,
  arrow = true,
  hidden = false,
  isOpen,
  clickable = false,
  float = false,
  className,
  'data-testid': dataTestId
}) => {
  const generatedAnchorId = useTooltipId('tooltip-anchor');
  const wrapsChildren = Boolean(children);
  const anchorElementId = wrapsChildren ? anchorId || generatedAnchorId : anchorId;

  const renderBody = ({ content: anchorContent }) => {
    const body = anchorContent || content;
    if (body == null || body === false || body === '') {
      return null;
    }
    return (
      <>
        {dataTestId ? <span data-testid={`${dataTestId}-tooltip`}>{body}</span> : body}
        {shortcut && <kbd className="tooltip-shortcut">{shortcut}</kbd>}
      </>
    );
  };

  return (
    <>
      {wrapsChildren && (
        <span id={anchorElementId} className={className} data-testid={dataTestId}>
          {children}
        </span>
      )}
      <Portal>
        <StyledTooltip
          id={id}
          anchorSelect={anchorSelect}
          anchorId={anchorElementId}
          render={renderBody}
          $variant={variant}
          $width={width}
          $maxWidth={width || maxWidth || (variant === 'rich' ? '320px' : '240px')}
          place={place}
          offset={offset}
          delayShow={delayShow}
          hidden={hidden}
          isOpen={isOpen}
          clickable={clickable}
          float={float}
          positionStrategy="fixed"
          noArrow={!arrow}
          opacity={1}
        />
      </Portal>
    </>
  );
};

export default Tooltip;
