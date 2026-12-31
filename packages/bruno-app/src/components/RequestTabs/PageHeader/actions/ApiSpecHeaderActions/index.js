import React from 'react';
import { useSelector } from 'react-redux';
import { findApiSpecByPathname } from 'utils/api-specs';
import useApiSpecMenu from 'components/Sidebar/ApiSpecs/ApiSpecItem/useApiSpecMenu';
import EnvironmentPicker from '../EnvironmentPicker';
import MoreActionsButton from '../MoreActionsButton';

const ApiSpecMenu = ({ apiSpec }) => {
  const { menuItems, dialogs } = useApiSpecMenu(apiSpec);
  return (
    <>
      {dialogs}
      <MoreActionsButton items={menuItems} menuTestId="api-spec-header-menu" />
    </>
  );
};

const ApiSpecHeaderActions = ({ collection, isScratchCollection, tab }) => {
  const apiSpec = useSelector((state) => findApiSpecByPathname(state.apiSpec.apiSpecs, tab.apiSpecPathname));
  return (
    <>
      {apiSpec && <ApiSpecMenu key={apiSpec.uid} apiSpec={apiSpec} />}
      <EnvironmentPicker collection={collection} isScratchCollection={isScratchCollection} />
    </>
  );
};

export default ApiSpecHeaderActions;
