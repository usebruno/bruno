import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import openCollectionModalReducer from 'providers/ReduxStore/slices/open-collection-modal';
import StartPage from './index';

jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({}));
jest.mock('hooks/useCreateTransientRequest', () => () => ({ collection: null, createRequest: jest.fn() }));
jest.mock('hooks/useCreateWorkspace', () => () => ({
  createWorkspace: jest.fn(),
  isCreateWorkspaceModalOpen: false,
  closeCreateWorkspaceModal: jest.fn()
}));
jest.mock('hooks/useCreateCollectionInWorkspace', () => () => ({ createCollection: jest.fn() }));
jest.mock('components/ToolHint', () => ({ children }) => children);
jest.mock('components/CreateTransientRequest', () => () => null);
jest.mock('components/WorkspaceSidebar/CreateWorkspace', () => () => null);
jest.mock('components/WorkspaceHome/WorkspaceEnvironments/CreateEnvironment', () => () => null);
jest.mock('components/Sidebar/ApiSpecs/CreateApiSpec', () => () => null);
jest.mock('components/MockServer/CreateMockServerModal', () => () => null);

const renderStartPage = () => {
  const store = configureStore({
    reducer: { openCollectionModal: openCollectionModalReducer }
  });
  render(
    <Provider store={store}>
      <ThemeProvider theme={themes.light}>
        <StartPage workspace={{ uid: 'ws-1', scratchCollectionUid: null }} />
      </ThemeProvider>
    </Provider>
  );
  return store;
};

describe('StartPage', () => {
  it('"Clone a collection from Git" opens the Git page on the Git repo URL tab', () => {
    const store = renderStartPage();

    fireEvent.click(screen.getByTestId('start-page-clone'));

    expect(store.getState().openCollectionModal).toMatchObject({ isOpen: true, page: 'git', gitTab: 'git-url' });
  });
});
