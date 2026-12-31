import { getWorkspaceTab } from './index';

describe('getWorkspaceTab', () => {
  it('builds the tab for the workspace Overview and Environments', () => {
    expect(getWorkspaceTab('scratch-1', 'workspaceOverview')).toEqual({ uid: 'scratch-1-overview', collectionUid: 'scratch-1', type: 'workspaceOverview' });
    expect(getWorkspaceTab('scratch-1', 'workspaceEnvironments')).toEqual({ uid: 'scratch-1-environments', collectionUid: 'scratch-1', type: 'workspaceEnvironments' });
  });
});
