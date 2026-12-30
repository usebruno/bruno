import { IconBox, IconConfetti, IconDatabase, IconFileCode, IconFolder, IconHome, IconRun, IconServer2, IconSettings, IconWorld } from '@tabler/icons';
import OpenAPISyncIcon from 'components/Icons/OpenAPISync';

export const SPECIAL_TAB_ICONS = {
  collection: { Icon: IconBox, size: 14 },
  folder: { Icon: IconFolder, size: 14 },
  runner: { Icon: IconRun, size: 14 },
  environments: { Icon: IconDatabase, size: 14 },
  globalEnvironments: { Icon: IconWorld, size: 14 },
  settings: { Icon: IconSettings, size: 14 },
  changelog: { Icon: IconConfetti, size: 14 },
  openapi: { Icon: OpenAPISyncIcon, size: 14, hasStroke: false },
  apiSpec: { Icon: IconFileCode, size: 14 },
  workspaceOverview: { Icon: IconHome, size: 14 },
  mockServer: { Icon: IconServer2, size: 14 }
};
