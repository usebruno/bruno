import React from 'react';
import { IconDatabase, IconWorld } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

const EnvironmentBadge = ({ icon: Icon, label, name, testId }) => {
  if (!name) {
    return null;
  }

  return (
    <span className="env-context-item" data-testid={testId} title={`${label}: ${name}`}>
      <Icon size={12} strokeWidth={1.5} className="env-context-icon" aria-hidden="true" />
      <span className="env-context-label">{label}:</span>{' '}
      <span className="env-context-name">{name}</span>
    </span>
  );
};

const ResponseEnvironmentContext = ({ executionContext }) => {
  const collectionEnvName = executionContext?.collectionEnvironment?.name;
  const globalEnvName = executionContext?.globalEnvironment?.name;

  if (!collectionEnvName && !globalEnvName) {
    return null;
  }

  return (
    <StyledWrapper
      role="region"
      aria-label="Response environment context"
      data-testid="response-environment-context"
    >
      <span className="env-context-prefix">Executed with</span>{' '}
      <EnvironmentBadge
        icon={IconDatabase}
        label="Collection"
        name={collectionEnvName}
        testId="response-collection-environment"
      />
      <EnvironmentBadge
        icon={IconWorld}
        label="Global"
        name={globalEnvName}
        testId="response-global-environment"
      />
    </StyledWrapper>
  );
};

export default ResponseEnvironmentContext;
