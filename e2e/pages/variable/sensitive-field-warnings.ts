import {
  test,
  Page
} from '../../playwright';
import { buildCodeMirrorLocators } from '../shared-ui/code-editor';

export const PLAINTEXT_WARNING = 'Store sensitive info as a secret variable or in a .env file';
export const ENVIRONMENT_FIELD_WARNING = 'Mark the environment variable as secret for better security';

export const requestVariableWarning = (name: string) => (
  `"${name}" is a request variable and is stored in plain text. Move it to an environment as a secret.`
);

export const hoverSensitiveWarning = async (page: Page, fieldName: string) => {
  await test.step(`Hover the sensitive data warning on "${fieldName}"`, async () => {
    await buildCodeMirrorLocators(page).sensitiveWarning(fieldName).hover();
  });
};
