import React from 'react';
import StyledWrapper from './StyledWrapper';

const SettingsGroup = ({ title, description, children, className = '' }) => {
  return (
    <StyledWrapper className={`settings-group ${className}`} data-testid="preferences-settings-group">
      {title ? <h3 className="settings-group-title select-none" data-testid="preferences-settings-group-title">{title}</h3> : null}
      {description ? <p className="settings-group-description" data-testid="preferences-settings-group-description">{description}</p> : null}
      <div className="settings-group-body">{children}</div>
    </StyledWrapper>
  );
};

export default SettingsGroup;
