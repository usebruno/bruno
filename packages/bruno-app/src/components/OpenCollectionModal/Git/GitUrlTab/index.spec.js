import React from 'react';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import openCollectionModalReducer from 'providers/ReduxStore/slices/open-collection-modal';
import { openCollectionsFromModal } from 'providers/ReduxStore/slices/open-collection-modal/actions';
import GitUrlTab from './index';

let mockCloneFormProps;

jest.mock('components/Sidebar/CloneGitRespository', () => ({
  __esModule: true,
  default: (props) => {
    mockCloneFormProps = props;
    return <div data-testid="clone-form" />;
  }
}));

jest.mock('providers/ReduxStore/slices/open-collection-modal/actions', () => ({
  openCollectionsFromModal: jest.fn((collectionPaths) => ({ type: 'test/open-collections-from-modal', payload: collectionPaths }))
}));

const REPOSITORY_URL = 'https://github.com/acme/payments.git';

const createStore = () => configureStore({ reducer: { openCollectionModal: openCollectionModalReducer } });

const renderGitUrlTab = (store = createStore()) => {
  const closeModal = jest.fn();
  const { unmount } = render(
    <Provider store={store}>
      <GitUrlTab params={{ url: REPOSITORY_URL }} closeModal={closeModal} />
    </Provider>
  );
  return { store, closeModal, unmount };
};

const isPageBusy = (store) => store.getState().openCollectionModal.pageBusy;

describe('GitUrlTab', () => {
  beforeEach(() => {
    mockCloneFormProps = undefined;
  });

  it('passes the URL the tab was opened with to the inline clone form', () => {
    renderGitUrlTab();

    expect(mockCloneFormProps.variant).toBe('inline');
    expect(mockCloneFormProps.initialUrl).toBe(REPOSITORY_URL);
  });

  it('marks the page busy while a clone runs and frees it when the clone ends', () => {
    const { store } = renderGitUrlTab();

    act(() => mockCloneFormProps.onBusyChange(true));
    expect(isPageBusy(store)).toBe(true);

    act(() => mockCloneFormProps.onBusyChange(false));
    expect(isPageBusy(store)).toBe(false);
  });

  it('keeps the page busy for a second clone when a clone from a closed tab ends', () => {
    const store = createStore();
    const firstTab = renderGitUrlTab(store);
    const firstCloneForm = mockCloneFormProps;
    act(() => firstCloneForm.onBusyChange(true));
    firstTab.unmount();
    renderGitUrlTab(store);
    act(() => mockCloneFormProps.onBusyChange(true));

    act(() => firstCloneForm.onBusyChange(false));

    expect(isPageBusy(store)).toBe(true);
  });

  it('opens the cloned collections from the modal', () => {
    renderGitUrlTab();

    act(() => mockCloneFormProps.onOpenCollections(['/repos/payments/collection']));

    expect(openCollectionsFromModal).toHaveBeenCalledWith(['/repos/payments/collection']);
  });

  it('closes the modal when the clone form is closed', () => {
    const { closeModal } = renderGitUrlTab();

    mockCloneFormProps.onClose();

    expect(closeModal).toHaveBeenCalledTimes(1);
  });
});
