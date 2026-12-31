import React from 'react';
import EnvironmentSelector from 'components/Environments/EnvironmentSelector';

const EnvironmentPicker = ({ collection, isScratchCollection }) => (
  <span>
    <EnvironmentSelector collection={collection} isWorkspace={isScratchCollection} />
  </span>
);

export default EnvironmentPicker;
