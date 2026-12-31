import { getHeaderGroup, HEADER_GROUP } from './groups';

describe('getHeaderGroup', () => {
  const groupOf = (type, isScratchCollection = true) => getHeaderGroup({ type }, isScratchCollection);

  it('gives app-wide tabs no header', () => {
    expect(groupOf('preferences')).toBeNull();
    expect(groupOf('changelog')).toBeNull();
  });

  it('gives both Global Environments tabs their own group', () => {
    expect(groupOf('global-environment-settings')).toBe(HEADER_GROUP.GLOBAL_ENVIRONMENTS);
    expect(groupOf('workspaceEnvironments')).toBe(HEADER_GROUP.GLOBAL_ENVIRONMENTS);
  });

  it('gives API specs and mock servers, with their routes, their own groups', () => {
    expect(groupOf('api-spec')).toBe(HEADER_GROUP.API_SPEC);
    expect(groupOf('mock-server')).toBe(HEADER_GROUP.MOCK_SERVER);
    expect(groupOf('mock-response')).toBe(HEADER_GROUP.MOCK_SERVER);
  });

  it('puts every other tab in the workspace or collection group, by where it lives', () => {
    expect(groupOf('workspaceOverview')).toBe(HEADER_GROUP.WORKSPACE);
    expect(groupOf('http-request')).toBe(HEADER_GROUP.WORKSPACE);
    expect(groupOf('http-request', false)).toBe(HEADER_GROUP.COLLECTION);
    expect(groupOf('collection-runner', false)).toBe(HEADER_GROUP.COLLECTION);
    expect(groupOf('openapi-spec', false)).toBe(HEADER_GROUP.COLLECTION);
  });
});
