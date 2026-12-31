import { HEADER_GROUP } from '../groups';
import WorkspaceHeaderActions from './WorkspaceHeaderActions';
import CollectionHeaderActions from './CollectionHeaderActions';
import EnvironmentPicker from './EnvironmentPicker';
import ApiSpecHeaderActions from './ApiSpecHeaderActions';
import MockServerHeaderActions from './MockServerHeaderActions';

export const HEADER_ACTIONS = {
  [HEADER_GROUP.WORKSPACE]: WorkspaceHeaderActions,
  [HEADER_GROUP.COLLECTION]: CollectionHeaderActions,
  [HEADER_GROUP.GLOBAL_ENVIRONMENTS]: EnvironmentPicker,
  [HEADER_GROUP.API_SPEC]: ApiSpecHeaderActions,
  [HEADER_GROUP.MOCK_SERVER]: MockServerHeaderActions
};
