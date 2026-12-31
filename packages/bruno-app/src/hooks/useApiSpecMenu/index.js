import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { showInFolder } from 'providers/ReduxStore/slices/collections/actions';
import { useIsMockServerEnabled } from 'utils/mock-server/is-enabled';
import { isOpenApiSpec } from 'utils/importers/openapi-collection';
import brunoPath from 'utils/common/path';
import CreateMockServerModal from 'components/MockServer/CreateMockServerModal';
import RenameApiSpec from 'components/Sidebar/ApiSpecs/RenameApiSpec';
import CloneApiSpec from 'components/Sidebar/ApiSpecs/CloneApiSpec';
import RemoveApiSpec from 'components/Sidebar/ApiSpecs/RemoveApiSpec';
import DeleteApiSpec from 'components/Sidebar/ApiSpecs/DeleteApiSpec';
import GenerateCollectionFromSpec from 'components/Sidebar/ApiSpecs/GenerateCollectionFromSpec';
import { getApiSpecMenuItems } from 'components/Sidebar/ApiSpecs/ApiSpecItem/getApiSpecMenuItems';

const useApiSpecMenu = (apiSpec) => {
  const dispatch = useDispatch();
  const isMockServerEnabled = useIsMockServerEnabled();
  const [openDialog, setOpenDialog] = useState(null);
  const closeDialog = () => setOpenDialog(null);

  const handleReveal = () => {
    dispatch(showInFolder(brunoPath.normalize(apiSpec.pathname))).catch((error) => {
      console.error('Error revealing the API spec', error);
      toast.error('Error revealing the API spec');
    });
  };

  const handleGenerateCollection = () => {
    if (!isOpenApiSpec(apiSpec.resolvedJson || apiSpec.json)) {
      toast.error('This file is not a valid OpenAPI document');
      return;
    }
    setOpenDialog('generate-collection');
  };

  const menuItems = getApiSpecMenuItems({
    isMockServerEnabled,
    handlers: {
      'generate-collection': handleGenerateCollection,
      'create-mock-server': () => setOpenDialog('create-mock-server'),
      'clone': () => setOpenDialog('clone'),
      'rename': () => setOpenDialog('rename'),
      'reveal': handleReveal,
      'remove': () => setOpenDialog('remove'),
      'delete': () => setOpenDialog('delete')
    }
  });

  const dialogs = (
    <>
      {openDialog === 'rename' && <RenameApiSpec apiSpec={apiSpec} onClose={closeDialog} />}
      {openDialog === 'clone' && <CloneApiSpec apiSpec={apiSpec} onClose={closeDialog} />}
      {openDialog === 'remove' && <RemoveApiSpec apiSpec={apiSpec} onClose={closeDialog} />}
      {openDialog === 'delete' && <DeleteApiSpec apiSpec={apiSpec} onClose={closeDialog} />}
      {openDialog === 'generate-collection' && <GenerateCollectionFromSpec apiSpec={apiSpec} onClose={closeDialog} />}
      {openDialog === 'create-mock-server' && isMockServerEnabled && (
        <CreateMockServerModal
          defaultSourceType="spec"
          defaultApiSpecUid={apiSpec.uid}
          onClose={closeDialog}
        />
      )}
    </>
  );

  return { menuItems, dialogs };
};

export default useApiSpecMenu;
