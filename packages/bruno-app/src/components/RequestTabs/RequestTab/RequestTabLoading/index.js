import React from 'react';
import GradientCloseButton from '../GradientCloseButton';

const RequestTabLoading = ({ handleCloseClick, name, method, methodColor }) => {
  return (
    <>
      <div className="flex items-baseline tab-label">
        {method && <span className="tab-method uppercase" style={{ color: methodColor }}>{method}</span>}
        <span className={method ? 'ml-1 tab-name' : 'tab-name'} title={name}>{name}</span>
      </div>
      <GradientCloseButton onClick={handleCloseClick} hasChanges={false} />
    </>
  );
};

export default RequestTabLoading;
