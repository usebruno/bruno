import {
  Page,
  expect
} from '../../playwright';
import { buildCodeMirrorLocators } from '../shared-ui/code-editor';

export const PLAINTEXT_WARNING = 'Store sensitive info as a secret variable or in a .env file';
export const ENVIRONMENT_FIELD_WARNING = 'Mark the environment variable as secret for better security';

export const requestVariableWarning = (name: string) => (
  `"${name}" is a request variable and is stored in plain text. Move it to an environment as a secret.`
);

export const expectSensitiveWarning = async (page: Page, fieldName: string, message: string) => {
  const codeMirror = buildCodeMirrorLocators(page);
  const warning = codeMirror.sensitiveWarning(fieldName);
  await expect(warning).toBeVisible();
  await warning.hover();
  await expect(codeMirror.sensitiveTooltip(message)).toBeVisible();
};
