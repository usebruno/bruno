import { createSlice } from '@reduxjs/toolkit';
import { uuid } from 'utils/common/index';
import { environmentSchema } from '@usebruno/schema';
import { getDataTypeFromValue, parseValueByDataType, resolveEnvironmentInheritance } from '@usebruno/common/utils';
import { cloneDeep, isEqual } from 'lodash';
import { applyScriptEnvVars, getScriptModifiedKeys, preserveVariableUids, writesCollidingSecrets, DUPLICATE_SECRET_NAMES_ERROR } from 'utils/environments';
import { getInvalidVariableNames, invalidVariableNamesError } from 'utils/common/variables';

const initialState = {
  globalEnvironments: [],
  activeGlobalEnvironmentUid: null,
  globalEnvironmentDraft: null,
  globalEnvironmentDraftsOfOtherWorkspaces: {},
  _scriptGlobalEnvBaseline: null
};

// Properties prefixed with `_` (e.g. `_scriptGlobalEnvBaseline`) are transient runtime state —
// never persisted to disk or included in exports.
export const globalEnvironmentsSlice = createSlice({
  name: 'global-environments',
  initialState,
  reducers: {
    updateGlobalEnvironments: (state, action) => {
      const newEnvs = action.payload?.globalEnvironments || [];
      const incomingActiveUid = action.payload?.activeGlobalEnvironmentUid ?? null;

      const resolvedActiveUid = incomingActiveUid && newEnvs.some((e) => e?.uid === incomingActiveUid)
        ? incomingActiveUid
        : null;

      // The full list is replaced. Copy saved row ids onto an environment that was already open.
      state.globalEnvironments = newEnvs.map((environment) => {
        const existing = state.globalEnvironments.find((candidate) => candidate?.uid === environment?.uid);
        if (!existing) {
          return environment;
        }
        return {
          ...environment,
          variables: preserveVariableUids(existing.variables, environment.variables)
        };
      });
      state.activeGlobalEnvironmentUid = resolvedActiveUid;
    },
    _addGlobalEnvironment: (state, action) => {
      const { name, uid, variables = [], color, extends: inheritedGlobalEnvironmentName } = action.payload;
      if (name?.length) {
        state.globalEnvironments.push({
          uid,
          name,
          variables,
          color,
          extends: inheritedGlobalEnvironmentName
        });
      }
    },
    _saveGlobalEnvironment: (state, action) => {
      const { environmentUid: globalEnvironmentUid, variables } = action.payload;
      if (globalEnvironmentUid) {
        const environment = state.globalEnvironments.find((env) => env?.uid == globalEnvironmentUid);
        if (environment) {
          environment.variables = variables;
        }
      }
    },
    _saveGlobalEnvironmentExtends: (state, action) => {
      const { environmentUid, extends: inheritedEnvironmentName } = action.payload;
      if (environmentUid) {
        const environment = state.globalEnvironments.find((env) => env?.uid == environmentUid);
        if (environment) {
          environment.extends = inheritedEnvironmentName;
        }
      }
    },
    _renameGlobalEnvironment: (state, action) => {
      const { environmentUid: globalEnvironmentUid, name } = action.payload;
      if (globalEnvironmentUid) {
        const environment = state.globalEnvironments.find((env) => env?.uid == globalEnvironmentUid);
        if (environment) {
          environment.name = name;
        }
      }
    },
    _copyGlobalEnvironment: (state, action) => {
      const { name, uid, variables, extends: inheritedGlobalEnvironmentName } = action.payload;
      if (name?.length && uid) {
        state.globalEnvironments.push({
          uid,
          name,
          variables,
          extends: inheritedGlobalEnvironmentName
        });
      }
    },
    _selectGlobalEnvironment: (state, action) => {
      const { environmentUid: globalEnvironmentUid } = action.payload;
      if (globalEnvironmentUid) {
        const environment = state.globalEnvironments.find((env) => env?.uid == globalEnvironmentUid);
        if (environment) {
          state.activeGlobalEnvironmentUid = globalEnvironmentUid;
        }
      } else {
        state.activeGlobalEnvironmentUid = null;
      }
    },
    _deleteGlobalEnvironment: (state, action) => {
      const { environmentUid: uid } = action.payload;
      if (uid) {
        state.globalEnvironments = state.globalEnvironments.filter((env) => env?.uid !== uid);
        if (uid === state.activeGlobalEnvironmentUid) {
          state.activeGlobalEnvironmentUid = null;
        }
      }
    },
    setGlobalEnvironmentDraft: (state, action) => {
      const { environmentUid, variables } = action.payload;
      state.globalEnvironmentDraft = { environmentUid, variables };
    },
    clearGlobalEnvironmentDraft: (state) => {
      state.globalEnvironmentDraft = null;
    },
    setAsideGlobalEnvironmentDraft: (state, action) => {
      const { workspaceUid } = action.payload;
      state.globalEnvironmentDraftsOfOtherWorkspaces = state.globalEnvironmentDraftsOfOtherWorkspaces || {};
      if (workspaceUid && state.globalEnvironmentDraft) {
        state.globalEnvironmentDraftsOfOtherWorkspaces[workspaceUid] = state.globalEnvironmentDraft;
      }
      state.globalEnvironmentDraft = null;
    },
    takeBackGlobalEnvironmentDraft: (state, action) => {
      const { workspaceUid } = action.payload;
      const draft = state.globalEnvironmentDraftsOfOtherWorkspaces?.[workspaceUid];
      if (!draft) {
        return;
      }
      delete state.globalEnvironmentDraftsOfOtherWorkspaces[workspaceUid];
      const isDotEnvDraft = draft.environmentUid?.startsWith('dotenv:');
      if (isDotEnvDraft || state.globalEnvironments.some((environment) => environment?.uid === draft.environmentUid)) {
        state.globalEnvironmentDraft = draft;
      }
    },
    _setScriptGlobalEnvBaseline: (state, action) => {
      state._scriptGlobalEnvBaseline = action.payload;
    },
    _clearScriptGlobalEnvBaseline: (state) => {
      state._scriptGlobalEnvBaseline = null;
    },
    _updateGlobalEnvironmentColor: (state, action) => {
      const { environmentUid, color } = action.payload;
      if (environmentUid) {
        state.globalEnvironments = state.globalEnvironments.map((env) => env?.uid == environmentUid ? { ...env, color } : env);
      }
    }
  }
});

export const {
  updateGlobalEnvironments,
  _addGlobalEnvironment,
  _saveGlobalEnvironment,
  _saveGlobalEnvironmentExtends,
  _renameGlobalEnvironment,
  _copyGlobalEnvironment,
  _selectGlobalEnvironment,
  _deleteGlobalEnvironment,
  _updateGlobalEnvironmentColor,
  setGlobalEnvironmentDraft,
  clearGlobalEnvironmentDraft,
  setAsideGlobalEnvironmentDraft,
  takeBackGlobalEnvironmentDraft,
  _setScriptGlobalEnvBaseline,
  _clearScriptGlobalEnvBaseline
} = globalEnvironmentsSlice.actions;

const getWorkspaceContext = (state) => {
  const workspaceUid = state.workspaces?.activeWorkspaceUid;
  const workspace = state.workspaces?.workspaces?.find((w) => w.uid === workspaceUid);
  return { workspaceUid, workspacePath: workspace?.pathname };
};

export const addGlobalEnvironment = ({ name, variables = [], color, extends: inheritedGlobalEnvironmentName }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const uid = uuid();
    const environment = { name, uid, variables, extends: inheritedGlobalEnvironmentName };
    const { ipcRenderer } = window;
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);

    environmentSchema
      .validate(environment)
      .then(() => ipcRenderer.invoke('renderer:create-global-environment', { name, uid, variables, color, extends: inheritedGlobalEnvironmentName, workspaceUid, workspacePath }))
      .then((result) => {
        const finalUid = result?.uid || uid;
        const finalName = result?.name || name;
        const finalVariables = result?.variables || variables;
        const finalColor = result?.color || color;
        dispatch(_addGlobalEnvironment({ name: finalName, uid: finalUid, variables: finalVariables, color: finalColor, extends: inheritedGlobalEnvironmentName }));
        return finalUid;
      })
      .then((finalUid) => dispatch(selectGlobalEnvironment({ environmentUid: finalUid })))
      .then(resolve)
      .catch(reject);
  });
};

export const copyGlobalEnvironment = ({ name, environmentUid: baseEnvUid }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);
    const globalEnvironments = state.globalEnvironments.globalEnvironments;
    const baseEnv = globalEnvironments?.find((env) => env?.uid == baseEnvUid);
    if (!baseEnv) {
      return reject(new Error('Base environment not found'));
    }
    const uid = uuid();
    const inheritedGlobalEnvironmentName = baseEnv.extends;
    const environment = { uid, name, variables: baseEnv.variables, extends: inheritedGlobalEnvironmentName };
    const { ipcRenderer } = window;

    environmentSchema
      .validate(environment)
      .then(() => ipcRenderer.invoke('renderer:create-global-environment', { uid, name, variables: baseEnv.variables, extends: inheritedGlobalEnvironmentName, workspaceUid, workspacePath }))
      .then((result) => {
        const finalUid = result?.uid || uid;
        const finalName = result?.name || name;
        const finalVariables = result?.variables || baseEnv.variables;
        dispatch(_copyGlobalEnvironment({ name: finalName, uid: finalUid, variables: finalVariables, extends: inheritedGlobalEnvironmentName }));
      })
      .then(resolve)
      .catch(reject);
  });
};

export const renameGlobalEnvironment = ({ name: newName, environmentUid }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);
    const globalEnvironments = state.globalEnvironments.globalEnvironments;
    const environment = globalEnvironments?.find((env) => env?.uid == environmentUid);
    if (!environment) {
      return reject(new Error('Environment not found'));
    }
    environmentSchema
      .validate(environment)
      .then(() => ipcRenderer.invoke('renderer:rename-global-environment', { name: newName, environmentUid, workspaceUid, workspacePath }))
      .then((result) => {
        const resolvedUid = result?.uid || environmentUid;
        dispatch(_renameGlobalEnvironment({ name: newName, environmentUid: resolvedUid }));
        return ipcRenderer
          .invoke('renderer:get-global-environments', { workspaceUid, workspacePath })
          .then((data) => {
            dispatch(updateGlobalEnvironments(data));
            if (resolvedUid !== environmentUid) {
              const currentState = getState();
              const draft = currentState.globalEnvironments.globalEnvironmentDraft;
              if (draft?.environmentUid === environmentUid) {
                dispatch(setGlobalEnvironmentDraft({ environmentUid: resolvedUid, variables: draft.variables }));
              }
            }
            return resolvedUid;
          });
      })
      .then((resolvedUid) => dispatch(_selectGlobalEnvironment({ environmentUid: resolvedUid })))
      .then(resolve)
      .catch(reject);
  });
};

export const saveGlobalEnvironment = ({ variables, environmentUid }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);
    const globalEnvironments = state.globalEnvironments.globalEnvironments;
    let environment = globalEnvironments?.find((env) => env?.uid == environmentUid);
    if (!environment) {
      const activeUid = state.globalEnvironments?.activeGlobalEnvironmentUid;
      const activeEnv = globalEnvironments?.find((env) => env?.uid == activeUid);
      if (activeEnv) {
        environment = activeEnv;
        environmentUid = activeEnv.uid;
      }
    }

    if (!environment) {
      return reject(new Error('Environment not found'));
    }

    // Guarded here rather than only in the editor panes, because cmd+S, autosave and the
    // save-all-drafts hotkey reach this thunk directly and `environmentSchema` accepts any name.
    const invalidNames = getInvalidVariableNames(variables);
    if (invalidNames.length > 0) {
      return reject(new Error(invalidVariableNamesError(invalidNames)));
    }

    if (writesCollidingSecrets(variables, environment.variables)) {
      return reject(new Error(DUPLICATE_SECRET_NAMES_ERROR));
    }

    const environmentToSave = { ...environment, variables };
    const { ipcRenderer } = window;

    environmentSchema
      .validate(environmentToSave)
      .then(() => ipcRenderer.invoke('renderer:save-global-environment', {
        environmentUid,
        variables,
        color: environment.color,
        extends: environment.extends,
        workspaceUid,
        workspacePath
      }))
      .then(() => dispatch(_saveGlobalEnvironment({ environmentUid, variables })))
      .then(resolve)
      .catch(reject);
  });
};

export const selectGlobalEnvironment = ({ environmentUid }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);

    ipcRenderer
      .invoke('renderer:select-global-environment', { environmentUid, workspaceUid, workspacePath })
      .then(() => dispatch(_selectGlobalEnvironment({ environmentUid })))
      .then(resolve)
      .catch(reject);
  });
};

export const deleteGlobalEnvironment = ({ environmentUid }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);

    ipcRenderer
      .invoke('renderer:delete-global-environment', { environmentUid, workspaceUid, workspacePath })
      .then(() => dispatch(_deleteGlobalEnvironment({ environmentUid })))
      .then(resolve)
      .catch(reject);
  });
};

export const globalEnvironmentsUpdateEvent = ({ globalEnvironmentVariables }) => (dispatch, getState) => {
  if (!globalEnvironmentVariables) return;

  const state = getState();

  const globalEnvironments = state?.globalEnvironments?.globalEnvironments || [];
  const environmentUid = state?.globalEnvironments?.activeGlobalEnvironmentUid;
  const environment = globalEnvironments?.find((env) => env?.uid == environmentUid);

  if (!environment || !environmentUid) return;

  const { inheritedVariables } = resolveEnvironmentInheritance({
    environments: globalEnvironments,
    targetEnvironment: environment
  });

  const skipKeys = ['__name__'];

  // add inherited variables names to `skipKeys` to avoid the `create new variable` path
  // except the variables whose values have been updated.
  // An inherited row holds the value as the file spells it — a string — while the script reports it
  // parsed by its `dataType`, so the inherited value has to be parsed to compare.
  Object.entries(globalEnvironmentVariables).forEach(([key, value]) => {
    if (inheritedVariables.find((iv) => (iv.name === key) && isEqual(parseValueByDataType(iv.value, iv.dataType), value))) {
      skipKeys.push(key);
    }
  });

  const draft = state?.globalEnvironments?.globalEnvironmentDraft;
  if (draft && draft.environmentUid === environmentUid && draft.variables) {
    const baseline = {};
    environment.variables?.forEach((v) => {
      if (v.enabled) baseline[v.name] = v.value;
    });
    dispatch(_setScriptGlobalEnvBaseline(baseline));

    dispatch(_saveGlobalEnvironment({ environmentUid, variables: draft.variables }));
    dispatch(clearGlobalEnvironmentDraft());
  }

  const updatedState = getState();
  const updatedEnv = updatedState?.globalEnvironments?.globalEnvironments?.find((env) => env?.uid == environmentUid);
  const baseline = updatedState?.globalEnvironments?._scriptGlobalEnvBaseline;
  let variables = cloneDeep(updatedEnv?.variables || []);

  variables = applyScriptEnvVars(variables, globalEnvironmentVariables, baseline, { skipKeys, inheritedVariables });

  // Re-infer dataType only for vars the script actually modified — preserves draft-only type edits
  // when a script does a structurally-equal no-op write.
  const modifiedKeys = getScriptModifiedKeys(globalEnvironmentVariables, baseline, { skipKeys });
  variables.forEach((v) => {
    if (!modifiedKeys.has(v.name)) return;
    const inferred = getDataTypeFromValue(globalEnvironmentVariables[v.name]);
    if (inferred === 'string') {
      delete v.dataType;
    } else {
      v.dataType = inferred;
    }
  });

  dispatch(_saveGlobalEnvironment({ environmentUid, variables }));

  const { ipcRenderer } = window;
  const { workspaceUid, workspacePath } = getWorkspaceContext(state);
  environmentSchema
    .validate({ ...environment, variables })
    .then(() => ipcRenderer.invoke('renderer:save-global-environment', {
      environmentUid,
      variables,
      color: environment.color,
      extends: environment.extends,
      workspaceUid,
      workspacePath
    }))
    .catch((err) => console.error('Failed to persist global environment:', err));
};

export const saveGlobalEnvironmentExtends = ({ environmentUid, extends: inheritedGlobalEnvironmentName }) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);

    ipcRenderer
      .invoke('renderer:save-global-environment-extends', {
        environmentUid,
        extends: inheritedGlobalEnvironmentName,
        workspaceUid,
        workspacePath
      })
      .then(() => dispatch(_saveGlobalEnvironmentExtends({ environmentUid, extends: inheritedGlobalEnvironmentName })))
      .then(resolve)
      .catch(reject);
  });
};

export const updateGlobalEnvironmentColor = (environmentUid, color) => (dispatch, getState) => {
  return new Promise((resolve, reject) => {
    const { ipcRenderer } = window;
    const state = getState();
    const { workspaceUid, workspacePath } = getWorkspaceContext(state);
    ipcRenderer.invoke('renderer:update-global-environment-color', { environmentUid, color, workspaceUid, workspacePath })
      .then(() => dispatch(_updateGlobalEnvironmentColor({ environmentUid, color })))
      .then(resolve)
      .catch(reject);
  });
};

export default globalEnvironmentsSlice.reducer;
