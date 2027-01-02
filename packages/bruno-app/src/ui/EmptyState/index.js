import React, { forwardRef } from 'react';
import StyledWrapper from './StyledWrapper';

const EmptyState = forwardRef(
  ({ icon = null, title, description, actions = null, size = 'md', className = '', ...rest }, ref) => (
    <StyledWrapper ref={ref} $size={size} className={className} {...rest}>
      {icon ? <span className="empty-state-icon" aria-hidden="true">{icon}</span> : null}
      {title ? <div className="empty-state-title">{title}</div> : null}
      {description ? <div className="empty-state-description">{description}</div> : null}
      {actions ? <div className="empty-state-actions">{actions}</div> : null}
    </StyledWrapper>
  )
);

EmptyState.displayName = 'EmptyState';

export default EmptyState;
