import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { IconAlertCircle } from '@tabler/icons';
import { ThemeProvider } from 'providers/Theme';
import openCollectionModalReducer from 'providers/ReduxStore/slices/open-collection-modal';
import {
  addFolderResultToSearch,
  loadImportableFiles,
  openWorkspaceFromModal
} from 'providers/ReduxStore/slices/open-collection-modal/actions';
import { ImportHandoffContext } from '../ImportHandoff';
import ChooseFolderNote from './index';

jest.mock('providers/ReduxStore/slices/open-collection-modal/actions', () => ({
  addFolderResultToSearch: jest.fn(),
  loadImportableFiles: jest.fn((files) => ({ type: 'test/load-importable-files', payload: files })),
  openWorkspaceFromModal: jest.fn((workspacePath) => ({ type: 'test/open-workspace', payload: workspacePath }))
}));

const TEAM_WORKSPACE_PATH = '/work/team-space';
const PAYMENTS_COLLECTION = { name: 'payments-api', path: '/work/team-space/payments-api' };
const POSTMAN_EXPORT = { name: 'postman.zip', path: '/work/exports/postman.zip', format: 'zip' };

const folderThatIsNotACollection = {
  type: 'message',
  note: { tone: 'danger', text: 'notes isn’t a Bruno collection.' }
};

const folderWithImportableFile = {
  type: 'message',
  note: {
    tone: 'info',
    text: 'exports isn’t a collection, but it has an importable file in it (postman.zip). That needs importing, not opening.',
    importFile: POSTMAN_EXPORT
  }
};

const workspaceWithNoCollections = {
  type: 'message',
  note: { tone: 'info', text: 'team-space is a Bruno workspace, not a collection.', workspacePath: TEAM_WORKSPACE_PATH }
};

const workspaceWithCollections = {
  type: 'list',
  collections: [PAYMENTS_COLLECTION],
  folders: [TEAM_WORKSPACE_PATH],
  note: { tone: 'info', text: 'These collections are part of the team-space workspace.', workspacePath: TEAM_WORKSPACE_PATH }
};

const foldersNotInSearch = {
  id: 'folder-result-1',
  type: 'list',
  collections: [PAYMENTS_COLLECTION],
  folders: ['/work/projects', '/work/api'],
  note: { tone: 'info', text: '', foldersToShow: ['/work/projects', '/work/api'] }
};

const oneFolderLeftToAdd = {
  ...foldersNotInSearch,
  folders: ['/work/projects'],
  note: { tone: 'info', text: '', foldersToShow: ['/work/projects'] }
};

const foldersNotInSearchWithSkippedFolder = {
  ...foldersNotInSearch,
  note: { tone: 'info', text: 'docs isn’t a collection, so it was skipped.', foldersToShow: ['/work/projects', '/work/api'] }
};

const foldersAddedToSearch = {
  ...foldersNotInSearch,
  addedToSearch: true,
  note: { tone: 'info', text: 'Bruno now also searches projects. Its collections show up in My computer tab too.' }
};

const foldersAlreadyInSearch = {
  ...foldersNotInSearch,
  folders: [],
  note: null
};

const foldersAlreadyInSearchWithWarning = {
  ...foldersNotInSearch,
  folders: [],
  note: { tone: 'warning', text: 'Bruno couldn’t read 1 folder inside it.' }
};

const renderChooseFolderNote = (folderResult) => {
  const initialState = openCollectionModalReducer(undefined, { type: 'init' });
  const store = configureStore({
    reducer: { openCollectionModal: openCollectionModalReducer },
    preloadedState: {
      openCollectionModal: { ...initialState, chooseFolder: { ...initialState.chooseFolder, result: folderResult } }
    }
  });
  const importFrom = jest.fn();
  render(
    <Provider store={store}>
      <ImportHandoffContext.Provider value={importFrom}>
        <ThemeProvider>
          <ChooseFolderNote />
        </ThemeProvider>
      </ImportHandoffContext.Provider>
    </Provider>
  );
  return { importFrom };
};

const note = () => screen.queryByTestId('open-collection-note');

describe('ChooseFolderNote', () => {
  beforeAll(() => {
    Element.prototype.checkVisibility = () => true;
  });

  afterAll(() => {
    delete Element.prototype.checkVisibility;
  });

  it('shows nothing before a folder has been chosen', () => {
    renderChooseFolderNote(null);

    expect(note()).not.toBeInTheDocument();
  });

  it('shows the note of the chosen folder', () => {
    renderChooseFolderNote(workspaceWithNoCollections);

    expect(note()).toHaveTextContent('team-space is a Bruno workspace, not a collection.');
  });

  it('shows the note in its tone', () => {
    renderChooseFolderNote(folderThatIsNotACollection);
    const { container: dangerIcon } = render(<IconAlertCircle />);

    expect(note().querySelector('.note-icon').innerHTML).toBe(dangerIcon.querySelector('svg').innerHTML);
  });

  it('offers no action when the note names no file, workspace or folders', () => {
    renderChooseFolderNote(folderThatIsNotACollection);

    expect(screen.queryByTestId('open-collection-note-action')).not.toBeInTheDocument();
  });

  it('offers to import the file the folder holds and hands it to the import', () => {
    const { importFrom } = renderChooseFolderNote(folderWithImportableFile);

    fireEvent.click(screen.getByRole('button', { name: 'Import it' }));

    expect(loadImportableFiles).toHaveBeenCalledWith([POSTMAN_EXPORT]);
    expect(importFrom).toHaveBeenCalledWith({ type: 'test/load-importable-files', payload: [POSTMAN_EXPORT] });
  });

  it('offers to open a workspace that has no collections listed', () => {
    renderChooseFolderNote(workspaceWithNoCollections);

    fireEvent.click(screen.getByRole('button', { name: 'Open workspace' }));

    expect(openWorkspaceFromModal).toHaveBeenCalledWith(TEAM_WORKSPACE_PATH);
  });

  it('offers to open the whole workspace when its collections are listed', () => {
    renderChooseFolderNote(workspaceWithCollections);

    fireEvent.click(screen.getByRole('button', { name: 'Open as workspace' }));

    expect(openWorkspaceFromModal).toHaveBeenCalledWith(TEAM_WORKSPACE_PATH);
  });

  it('asks to show several picked folders, naming them on the highlighted "these folders"', () => {
    renderChooseFolderNote(foldersNotInSearch);
    const folders = screen.getByTestId('choose-folder-note-folders');

    expect(note()).toHaveTextContent('Show these folders in My computer tab every time?');
    expect(folders).toHaveTextContent('these folders');
    expect(folders).toHaveAttribute('data-tooltip-content', 'projects\napi');
    expect(folders).toHaveAccessibleName('these folders: projects, api');
  });

  it('says "this folder" when one picked folder is left to add, and still names it', () => {
    renderChooseFolderNote(oneFolderLeftToAdd);
    const folders = screen.getByTestId('choose-folder-note-folders');

    expect(note()).toHaveTextContent('Show this folder in My computer tab every time?');
    expect(folders).toHaveAttribute('data-tooltip-content', 'projects');
  });

  it('asks about the folders before the rest of the note', () => {
    renderChooseFolderNote(foldersNotInSearchWithSkippedFolder);

    expect(note()).toHaveTextContent('Show these folders in My computer tab every time? docs isn’t a collection, so it was skipped.');
  });

  it('names no folders on hover in a note that does not ask to show several', () => {
    renderChooseFolderNote(foldersAddedToSearch);

    expect(screen.queryByTestId('choose-folder-note-folders')).not.toBeInTheDocument();
  });

  it('offers to add the folders to the search locations', () => {
    addFolderResultToSearch.mockReturnValue(() => Promise.resolve());
    renderChooseFolderNote(foldersNotInSearch);

    fireEvent.click(screen.getByRole('button', { name: 'Add to search locations' }));

    expect(addFolderResultToSearch).toHaveBeenCalledTimes(1);
  });

  it('moves focus to Dismiss when Add to search locations is pressed', () => {
    addFolderResultToSearch.mockReturnValue(() => Promise.resolve());
    renderChooseFolderNote(foldersNotInSearch);
    const addButton = screen.getByRole('button', { name: 'Add to search locations' });
    addButton.focus();

    fireEvent.click(addButton);

    expect(screen.getByRole('button', { name: 'Dismiss' })).toHaveFocus();
  });

  it('adds the folders only once when pressed again before the first add finishes', async () => {
    let finishAdding;
    addFolderResultToSearch.mockReturnValue(() => new Promise((resolve) => {
      finishAdding = resolve;
    }));
    renderChooseFolderNote(foldersNotInSearch);
    const addButton = screen.getByRole('button', { name: 'Add to search locations' });

    fireEvent.click(addButton);
    fireEvent.click(addButton);
    expect(addFolderResultToSearch).toHaveBeenCalledTimes(1);

    await act(async () => finishAdding());
    fireEvent.click(addButton);

    expect(addFolderResultToSearch).toHaveBeenCalledTimes(2);
  });

  it('offers no action once the folders are in the search locations', () => {
    renderChooseFolderNote(foldersAddedToSearch);

    expect(note()).toHaveTextContent('Bruno now also searches projects.');
    expect(screen.queryByTestId('open-collection-note-action')).not.toBeInTheDocument();
  });

  it('shows nothing when the listed folders are already searched and there is nothing to warn about', () => {
    renderChooseFolderNote(foldersAlreadyInSearch);

    expect(note()).not.toBeInTheDocument();
  });

  it('shows the warning without offering to add folders that are already searched', () => {
    renderChooseFolderNote(foldersAlreadyInSearchWithWarning);

    expect(note()).toHaveTextContent('Bruno couldn’t read 1 folder inside it.');
    expect(screen.queryByTestId('open-collection-note-action')).not.toBeInTheDocument();
  });

  it('goes away when it is dismissed', () => {
    renderChooseFolderNote(foldersNotInSearch);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(note()).not.toBeInTheDocument();
  });
});
