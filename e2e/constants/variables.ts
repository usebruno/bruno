export type VariableDataType = 'string' | 'number' | 'boolean' | 'object';

export const PLAINTEXT_WARNING = 'Store sensitive info as a secret variable or in a .env file';
export const ENVIRONMENT_FIELD_WARNING = 'Mark the environment variable as secret for better security';

export const requestVariableWarning = (name: string) => (
  `"${name}" is a request variable and is stored in plain text. Move it to an environment as a secret.`
);

export type SecretDatatypeCase = {
  dataType: Exclude<VariableDataType, 'string'>;
  varName: string;
  value: string;
  revealContains: string;
};

export const SECRET_DATATYPE_CASES: SecretDatatypeCase[] = [
  { dataType: 'number', varName: 'secretNumber', value: '12345', revealContains: '12345' },
  { dataType: 'boolean', varName: 'secretBoolean', value: 'true', revealContains: 'true' },
  { dataType: 'object', varName: 'secretObject', value: '{"k":1}', revealContains: '"k"' }
];
