import React, { forwardRef } from 'react';
import { IconAlertCircle, IconAlertTriangle, IconCircleCheck, IconInfoCircle, IconX } from '@tabler/icons';
import ActionIcon from '../ActionIcon';
import StyledWrapper from './StyledWrapper';

const ICONS = {
  info: IconInfoCircle,
  success: IconCircleCheck,
  warning: IconAlertTriangle,
  danger: IconAlertCircle,
  muted: IconInfoCircle
};

/**
 * A message that stays on the page. Use a toast for one that disappears.
 */
const Alert = forwardRef(
  (
    {
      children,
      title,
      status = 'info',
      size = 'md',
      icon,
      actions = null,
      onClose,
      className = '',
      'data-testid': testId,
      ...rest
    },
    ref
  ) => {
    const DefaultIcon = ICONS[status] || ICONS.info;
    const iconNode = icon === undefined ? <DefaultIcon size={size === 'sm' ? 14 : 16} strokeWidth={1.75} /> : icon;

    return (
      <StyledWrapper
        ref={ref}
        // Errors are read out straight away, the others wait for a pause.
        role={status === 'danger' ? 'alert' : 'status'}
        $status={status}
        $size={size}
        className={className}
        data-testid={testId}
        {...rest}
      >
        {iconNode ? <span className="alert-icon" aria-hidden="true">{iconNode}</span> : null}
        <div className="alert-body">
          <div className="alert-content">
            {title ? <div className="alert-title">{title}</div> : null}
            {children}
          </div>
          {actions ? <div className="alert-actions">{actions}</div> : null}
        </div>
        {onClose ? (
          <ActionIcon
            type="button"
            size="xs"
            label="Dismiss"
            aria-label="Dismiss"
            className="alert-close"
            onClick={onClose}
            data-testid={testId ? `${testId}-close` : undefined}
          >
            <IconX size={14} strokeWidth={1.75} aria-hidden="true" />
          </ActionIcon>
        ) : null}
      </StyledWrapper>
    );
  }
);

Alert.displayName = 'Alert';

export default Alert;
