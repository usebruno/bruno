import React from 'react';
import StatusBadge from 'ui/StatusBadge';
import { getBadgeStatus } from './getBadgeStatus';

const Status = ({ statusCode }) => {
  const isStringCode = typeof statusCode === 'string' && statusCode.length > 0;
  const isStatusKnown = (typeof statusCode === 'number' && statusCode > 0) || isStringCode;

  return (
    <StatusBadge
      status={getBadgeStatus(statusCode)}
      variant={isStatusKnown ? 'light' : 'ghost'}
      size="md"
      data-testid="timeline-status"
    >
      {statusCode}
    </StatusBadge>
  );
};

export default Status;
