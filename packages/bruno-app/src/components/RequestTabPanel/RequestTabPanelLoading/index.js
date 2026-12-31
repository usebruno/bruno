import React from 'react';
import { IconLoader2 } from '@tabler/icons';
import Button from 'ui/Button';

const RequestTabPanelLoading = ({ name, collectionName, onLoadNow }) => {
  if (onLoadNow) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 text-muted" data-testid="request-tab-panel-not-loaded">
        <span>{`${collectionName || 'This collection'} isn't loaded yet`}</span>
        <Button size="sm" variant="outline" onClick={onLoadNow} data-testid="request-tab-panel-load-now">Load now</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full gap-3 text-muted" data-testid="request-tab-panel-loading">
      <IconLoader2 className="animate-spin" size={24} strokeWidth={1.5} />
      <span>Loading {name ? `"${name}"` : 'request'}...</span>
    </div>
  );
};

export default RequestTabPanelLoading;
