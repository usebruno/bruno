import React from 'react';
import { IconLoader2 } from '@tabler/icons';

// `name` is a request or tab name and is shown quoted; `label` is plain UI wording (e.g. "console").
const RequestTabPanelLoading = ({ name, label }) => {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-3 text-muted" data-testid="request-tab-panel-loading">
      <IconLoader2 className="animate-spin" size={24} strokeWidth={1.5} />
      <span>Loading {label ?? (name ? `"${name}"` : 'request')}...</span>
    </div>
  );
};

export default RequestTabPanelLoading;
