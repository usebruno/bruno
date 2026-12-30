import { useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { folderNoteDismissed } from 'providers/ReduxStore/slices/open-collection-modal';
import {
  addFolderResultToSearch,
  loadImportableFiles,
  openWorkspaceFromModal
} from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { useImportHandoff } from '../ImportHandoff';
import Note from '../Note';
import { focusNextTabbable } from '../utils/focus';
import ShowFoldersQuestion from './ShowFoldersQuestion';

const ChooseFolderNote = () => {
  const dispatch = useDispatch();
  const importFrom = useImportHandoff();
  const isAddingToSearchRef = useRef(false);
  const result = useSelector((state) => state.openCollectionModal.chooseFolder.result);
  const note = result?.note;

  if (!note) {
    return null;
  }

  const isNoteOverList = result.type === 'list' && result.collections.length > 0;
  const canAddFoldersToSearch = !result.addedToSearch && result.folders?.length > 0;

  const addFoldersToSearch = (event) => {
    focusNextTabbable(event.currentTarget);
    if (isAddingToSearchRef.current) {
      return;
    }
    isAddingToSearchRef.current = true;
    dispatch(addFolderResultToSearch()).finally(() => {
      isAddingToSearchRef.current = false;
    });
  };

  const getNoteAction = () => {
    if (note.importFile) {
      return { label: 'Import it', onClick: () => importFrom(loadImportableFiles([note.importFile])) };
    }
    if (note.workspacePath) {
      return {
        label: isNoteOverList ? 'Open as workspace' : 'Open workspace',
        onClick: () => dispatch(openWorkspaceFromModal(note.workspacePath))
      };
    }
    if (canAddFoldersToSearch) {
      return { label: 'Add to search locations', onClick: addFoldersToSearch };
    }
    return null;
  };

  return (
    <Note tone={note.tone} action={getNoteAction()} onDismiss={() => dispatch(folderNoteDismissed())}>
      {note.foldersToShow ? (
        <ShowFoldersQuestion folders={note.foldersToShow} suffix={note.text} />
      ) : note.text}
    </Note>
  );
};

export default ChooseFolderNote;
