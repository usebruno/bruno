import { saveMockResponse } from 'providers/ReduxStore/slices/mock-server/index';
import { syncMockResponseEditorSaved } from 'providers/ReduxStore/slices/collections';
import { restoreTabs, updateTabMeta } from 'providers/ReduxStore/slices/tabs';
import { resolveMockResponseLocation, getMockResponseNameError, getMockResponseDescriptionError } from 'utils/mock-server/mock-responses';
import { findMockServerInstance, isMockServerTab } from 'utils/mock-server/mock-server-instances';
import { isMockServerEnabled } from 'utils/mock-server/is-enabled';
import { mockResponseFromEditorItem } from 'utils/mock-server/mock-responses/editor';

export const saveMockResponseEditor = (responseUid) => async (dispatch, getState) => {
  const state = getState();
  const editor = state.collections.mockResponseEditors[responseUid];
  if (!editor) {
    throw new Error('Mock response draft not found');
  }

  const instance = findMockServerInstance(state, editor.mockServerUid);
  if (!instance) {
    throw new Error('Mock server not found');
  }

  const mockResponse = mockResponseFromEditorItem(editor.item, responseUid, editor.rules, editor.savedMockResponse);
  const validationError = getMockResponseNameError(mockResponse.name)
    || getMockResponseDescriptionError(mockResponse.description);
  if (validationError) {
    throw new Error(validationError);
  }

  const { workspaces, activeWorkspaceUid } = state.workspaces;
  const activeWorkspace = workspaces.find((workspace) => workspace.uid === activeWorkspaceUid) || null;
  const result = await dispatch(saveMockResponse({
    ...resolveMockResponseLocation(instance, workspaces, activeWorkspace),
    response: mockResponse
  })).unwrap();

  dispatch(syncMockResponseEditorSaved({
    responseUid,
    mockResponse: result.response
  }));
  dispatch(updateTabMeta({
    uid: responseUid,
    tabName: result.response.name,
    responseName: result.response.name
  }));

  return result.response;
};

export const isDisabledMockServerTab = (_state, tab) => !isMockServerEnabled() && isMockServerTab(tab);

export const restoreCollectionTabs = (payload) => (dispatch, getState) => {
  const tabs = payload.tabs.filter((tab) => !isDisabledMockServerTab(getState(), tab));
  dispatch(restoreTabs({ ...payload, tabs }));
};

export const browseMockServerSpec = () => async () => {
  const result = await window.ipcRenderer.invoke('renderer:mock-server-browse-spec');
  if (!result.success) {
    throw new Error(result.error);
  }

  return result.specPath;
};
