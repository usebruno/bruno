import React from 'react';
import { getTabType } from 'providers/ReduxStore/slices/tabs/types';
import { getTabLabelTitle } from 'utils/tabs/tabLabel';
import GradientCloseButton from './GradientCloseButton';
import SpecialTabIcon from './SpecialTabIcon';

const SpecialTab = ({ handleCloseClick, type, label, handleDoubleClick, hasDraft, needsAttention }) => {
  const { isMonospace = false, testId } = getTabType(type).label || {};
  const nameClassName = isMonospace ? `ml-1 font-mono ${type}` : 'ml-1 tab-name';

  return (
    <>
      <div className="flex items-center tab-label" onDoubleClick={handleDoubleClick}>
        <SpecialTabIcon type={type} />
        <span className={nameClassName} data-testid={testId || undefined} title={getTabLabelTitle(label)}>
          {label.primary}
          {label.secondary && <span className="tab-name-context">{label.secondary}</span>}
        </span>
        {needsAttention && (
          <span className="tab-attention-dot shrink-0 w-1.5 h-1.5 ml-1 mr-1 rounded-full" title="Sync source needs review" data-testid="openapi-sync-tab-pending-dot" />
        )}
      </div>

      <GradientCloseButton hasChanges={hasDraft} onClick={handleCloseClick} />
    </>
  );
};

export default SpecialTab;
