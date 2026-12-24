import { renderHook } from '@testing-library/react';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { setIsCreatingCollection } from 'providers/ReduxStore/slices/app';
import { toggleSidebarCollapse } from 'providers/ReduxStore/slices/sidebar';
import useCreateCollectionInWorkspace from './index';

jest.mock('react-redux', () => ({
  useDispatch: jest.fn(),
  useSelector: jest.fn()
}));

jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn() } }));

jest.mock('providers/ReduxStore/slices/app', () => ({
  setIsCreatingCollection: jest.fn((value) => ({ type: 'setIsCreatingCollection', value }))
}));

jest.mock('providers/ReduxStore/slices/sidebar', () => ({
  toggleSidebarCollapse: jest.fn(() => ({ type: 'toggleSidebarCollapse' }))
}));

const WORKSPACE = { uid: 'ws', pathname: '/workspaces/team' };

const withState = ({ collapsed, isCreatingCollection }) =>
  useSelector.mockImplementation((selector) => selector({ app: { isCreatingCollection }, sidebar: { collapsed } }));

describe('useCreateCollectionInWorkspace', () => {
  let dispatch;

  beforeEach(() => {
    jest.clearAllMocks();
    dispatch = jest.fn();
    useDispatch.mockReturnValue(dispatch);
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue(undefined) };
  });

  it('prepares the collections folder, expands the sidebar and starts the inline create', async () => {
    withState({ collapsed: true, isCreatingCollection: false });
    const { result } = renderHook(() => useCreateCollectionInWorkspace(WORKSPACE));

    await result.current.createCollection();

    expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:ensure-collections-folder', '/workspaces/team');
    expect(dispatch).toHaveBeenCalledWith(toggleSidebarCollapse());
    expect(dispatch).toHaveBeenCalledWith(setIsCreatingCollection(true));
  });

  it('does nothing while a collection is already being created', async () => {
    withState({ collapsed: false, isCreatingCollection: true });
    const { result } = renderHook(() => useCreateCollectionInWorkspace(WORKSPACE));

    await result.current.createCollection();

    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('reports a workspace without a folder', async () => {
    withState({ collapsed: false, isCreatingCollection: false });
    const { result } = renderHook(() => useCreateCollectionInWorkspace({ uid: 'ws' }));

    await result.current.createCollection();

    expect(toast.error).toHaveBeenCalledWith('Workspace path not found');
  });
});
