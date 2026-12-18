import React, { forwardRef } from 'react';
import StyledWrapper from './StyledWrapper';

const GitRepoHeader = forwardRef(({ icon, name, badge, children, testIds = {}, className = '', ...rest }, ref) => (
  <StyledWrapper ref={ref} className={`flex items-center gap-3 ${className}`.trim()} data-testid={testIds.root} {...rest}>
    <span className="git-repo-header-tile flex items-center justify-center flex-shrink-0">{icon}</span>
    <span className="flex flex-col min-w-0">
      <span className="flex items-center gap-2 min-w-0">
        <strong className="git-repo-header-name truncate" data-testid={testIds.name}>{name}</strong>
        {badge}
      </span>
      <span className="git-repo-header-detail flex items-center gap-2 min-w-0">{children}</span>
    </span>
  </StyledWrapper>
));

GitRepoHeader.displayName = 'GitRepoHeader';

export default GitRepoHeader;
