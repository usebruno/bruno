import React from 'react';
import QuestionCircle from 'components/Icons/QuestionCircle';
import InfoCircle from 'components/Icons/InfoCircle';
import classnames from 'classnames';
import Tooltip from 'ui/Tooltip';

const iconMap = {
  question: QuestionCircle,
  info: InfoCircle
};

const Help = ({ children, width = 200, placement = 'right', icon = 'question', iconComponent: IconComponent, size = 14, className, dataTestId }) => {
  const ResolvedIcon = IconComponent || iconMap[icon] || QuestionCircle;

  return (
    <div className="flex items-center">
      <span
        ref={iconRef}
        className="flex items-center"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={() => setShowTooltip(false)}
        data-testid={dataTestId}
      >
        <ResolvedIcon size={size} />
      </span>
      {showTooltip && position && createPortal(
        <StyledWrapper
          className="z-50 rounded-md p-3"
          data-testid={dataTestId ? `${dataTestId}-tooltip` : undefined}
          style={{
            position: 'fixed',
            ...position,
            width: `${width}px`
          }}
        >
          {children}
        </StyledWrapper>,
        document.body
      )}
    </div>
    <Tooltip
      content={children}
      place={placement}
      variant="rich"
      width={`${width}px`}
      className={classnames('inline-flex items-center', className)}
      data-testid={dataTestId}
    >
      <ResolvedIcon size={size} />
    </Tooltip>
  );
};

export default Help;
