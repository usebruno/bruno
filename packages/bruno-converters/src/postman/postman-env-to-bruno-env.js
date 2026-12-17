import each from 'lodash/each';
import { invalidVariableCharacterRegex } from '../constants';
import { uuid } from '../common';
import { transformDescription } from './helpers/values';

const isSecret = (variable) => {
  return variable.type === 'secret' || variable.secret === true;
};

const importPostmanEnvironmentVariables = (brunoEnvironment, values = []) => {
  brunoEnvironment.variables = brunoEnvironment.variables || [];

  each(values.filter((i) => !(i.key == null && i.value == null)), (i) => {
    const brunoEnvironmentVariable = {
      uid: uuid(),
      name: (i.key ?? '').replace(invalidVariableCharacterRegex, '_'),
      value: i.value ?? '',
      enabled: i.enabled ?? true,
      type: 'text',
      secret: isSecret(i),
      description: transformDescription(i.description)
    };

    brunoEnvironment.variables.push(brunoEnvironmentVariable);
  });
};

const importPostmanEnvironment = (environment) => {
  const brunoEnvironment = {
    name: environment.name,
    variables: []
  };

  importPostmanEnvironmentVariables(brunoEnvironment, environment.values);
  return brunoEnvironment;
};

export const postmanToBrunoEnvironment = (postmanEnvironment) => {
  try {
    return importPostmanEnvironment(postmanEnvironment);
  } catch (err) {
    throw new Error('Unable to parse the postman environment json file', { cause: err });
  }
};

export default postmanToBrunoEnvironment;
