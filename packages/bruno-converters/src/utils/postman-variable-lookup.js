// Evaluate the key once and preserve falsy values that shadow broader scopes.
// Limit lookup to scopes with Postman counterparts. Folder and request variables are Bruno-specific.
export const postmanVariableGetter = '(key => bru.hasVar(key) ? bru.getVar(key)'
  + ' : bru.hasEnvVar(key) ? bru.getEnvVar(key)'
  + ' : bru.hasCollectionVar(key) ? bru.getCollectionVar(key) : bru.getGlobalEnvVar(key))';

export const postmanVariableHas = '(key => bru.hasVar(key) || bru.hasEnvVar(key)'
  + ' || bru.hasCollectionVar(key) || bru.hasGlobalEnvVar(key))';
