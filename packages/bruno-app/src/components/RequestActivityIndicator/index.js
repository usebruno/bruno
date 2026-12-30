import React from 'react';
import { useSelector } from 'react-redux';
import { IconAlertTriangle, IconCheck } from '@tabler/icons';
import { getStatusCodeClassname } from 'components/ResponsePane/StatusCode';
import StatusCodeWrapper from 'components/ResponsePane/StatusCode/StyledWrapper';
import Spinner from 'ui/Spinner';

const isRequestRunning = (item) => ['queued', 'sending'].includes(item?.requestState);

// Whether the request runs or has a response the user has not seen yet.
export const useHasRequestActivity = (item) => {
  const hasUnseenResponse = useSelector((state) => !!state.tabs.unseenResponses[item?.uid]);
  return isRequestRunning(item) || (hasUnseenResponse && !!item.response);
};

// A spinner while the request runs, then a check (2xx) or warning (anything else), coloured like the response pane's status code.
const RequestActivityIndicator = ({ item }) => {
  if (!useHasRequestActivity(item)) return null;

  if (isRequestRunning(item)) {
    return <Spinner size="sm" label="Request is running" data-testid="request-running-indicator" />;
  }

  const { status } = item.response;
  const statusClassname = getStatusCodeClassname(status);
  const Icon = statusClassname === 'text-ok' ? IconCheck : IconAlertTriangle;
  return (
    <StatusCodeWrapper as="span" className={`flex ${statusClassname}`} title={`Response: ${status}`} data-testid="unseen-response-badge">
      <Icon size={16} strokeWidth={2} />
    </StatusCodeWrapper>
  );
};

export default RequestActivityIndicator;
