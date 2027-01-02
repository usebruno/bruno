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
