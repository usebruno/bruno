import React from 'react';
import Spinner from 'ui/Spinner';

const RequestTabPanelLoading = ({ name }) => {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-3 text-muted" data-testid="request-tab-panel-loading">
      <Spinner size="lg" />
      <span>Loading {name ? `"${name}"` : 'request'}...</span>
    </div>
  );
};

export default RequestTabPanelLoading;
