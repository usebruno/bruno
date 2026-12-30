import React from 'react';
import { useSelector } from 'react-redux';
import { IconAlertTriangle, IconCheck } from '@tabler/icons';
import { getStatusCodeClassname } from 'components/ResponsePane/StatusCode';
import StatusCodeWrapper from 'components/ResponsePane/StatusCode/StyledWrapper';
import Spinner from 'ui/Spinner';

const isRequestRunning = (item) => ['queued', 'sending'].includes(item?.requestState);

// Describes the running request or its unseen response; null when there is neither.
// Also the tooltip of the indicator's parent, since hovering swaps the indicator for the menu or close icon.
export const useRequestActivityTitle = (item) => {
  const hasUnseenResponse = useSelector((state) => !!state.tabs.unseenResponses[item?.uid]);
  if (isRequestRunning(item)) return 'Request is running';
  return hasUnseenResponse && item.response ? `Response: ${item.response.status}` : null;
};

// A spinner while the request runs, then a check (2xx) or warning (anything else), coloured like the response pane's status code.
const RequestActivityIndicator = ({ item }) => {
  const title = useRequestActivityTitle(item);
  if (!title) return null;

  if (isRequestRunning(item)) {
    return <Spinner size="sm" label={title} data-testid="request-running-indicator" />;
  }

  const { status } = item.response;
  const statusClassname = getStatusCodeClassname(status);
  const Icon = statusClassname === 'text-ok' ? IconCheck : IconAlertTriangle;
  return (
    <StatusCodeWrapper as="span" className={`flex ${statusClassname}`} title={title} data-testid="unseen-response-badge">
      <Icon size={16} strokeWidth={2} />
    </StatusCodeWrapper>
  );
};

export default RequestActivityIndicator;
