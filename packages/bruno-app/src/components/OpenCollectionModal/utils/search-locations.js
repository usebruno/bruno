import { SEARCH_LOCATION_KINDS } from '@usebruno/common';
import { tildify } from 'utils/common/home-path';

const GROUP_STATUS_PRECEDENCE = ['scanning', 'denied', 'missing'];
const WHOLE_COMPUTER_KINDS = new Set([SEARCH_LOCATION_KINDS.HOME, SEARCH_LOCATION_KINDS.COMPUTER]);

const isWorkspace = (location) => location.kind === SEARCH_LOCATION_KINDS.WORKSPACE;

const isWholeComputer = (location) => WHOLE_COMPUTER_KINDS.has(location.kind);

export const searchesWholeComputer = (locations) => locations.some(isWholeComputer);

export const countSearchLocations = (locations) => {
  const separateCount = locations.filter((location) => !isWorkspace(location) && !isWholeComputer(location)).length;
  return separateCount + (locations.some(isWorkspace) ? 1 : 0) + (searchesWholeComputer(locations) ? 1 : 0);
};

const toWorkspaceGroupStatus = (workspaces) => {
  const status = GROUP_STATUS_PRECEDENCE.find((candidate) => workspaces.some((workspace) => workspace.status === candidate));
  if (status) {
    return status;
  }
  return workspaces.every((workspace) => workspace.status === 'idle') ? 'idle' : 'done';
};

const toWorkspaceGroupRow = (workspaces, homePath) => ({
  id: 'all-workspaces',
  kind: SEARCH_LOCATION_KINDS.WORKSPACE,
  path: null,
  title: workspaces.map((workspace) => tildify(workspace.path, homePath)).join('\n'),
  status: toWorkspaceGroupStatus(workspaces),
  found: workspaces.reduce((sum, workspace) => sum + workspace.found, 0)
});

export const toLocationRows = (locations, homePath) => {
  const workspaces = locations.filter(isWorkspace);
  return locations
    .filter((location) => !isWholeComputer(location) && (!isWorkspace(location) || location === workspaces[0]))
    .map((location) => (isWorkspace(location) ? toWorkspaceGroupRow(workspaces, homePath) : { ...location, title: location.path }));
};

export const describeLocationStatus = ({ status, found }) => {
  switch (status) {
    case 'scanning':
      return { text: 'Scanning…', isProblem: false };
    case 'denied':
      return { text: 'No access', isProblem: true };
    case 'missing':
      return { text: 'Not found', isProblem: true };
    case 'done':
      return { text: `${found} found`, isProblem: false };
    case 'idle':
      return { text: 'Not scanned', isProblem: false };
  }
};
