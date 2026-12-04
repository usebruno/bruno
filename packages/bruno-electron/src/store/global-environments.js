const fs = require('fs');
const _ = require('lodash');
const Store = require('electron-store');
const { parseValueByDataType, valueToString } = require('@usebruno/common/utils');
const { encryptStringSafe, decryptStringSafe } = require('../utils/encryption');
const { environmentSchema } = require('@usebruno/schema');
const { posixifyPath, isWindowsOS } = require('../utils/filesystem');

class GlobalEnvironmentsStore {
  constructor() {
    this.store = new Store({
      name: 'global-environments',
      clearInvalidConfig: true,
      // electron-store's writes are atomic (write a new temp file, then rename it
      // over the target), so this mode is re-applied on every write, not only on
      // first creation — a store left over at the previous default (0o666, i.e.
      // 0o644 under a typical umask) is restricted the next time it's written, the
      // same way a pre-fix environment file self-heals on its next save.
      configFileMode: 0o600
    });

    // Belt and suspenders: under a Snap packaging build (process.env.SNAP), the
    // underlying `conf` library writes in place with plain fs.writeFileSync instead
    // of its usual write-a-temp-file-then-rename approach, so configFileMode above
    // never gets a newly created file to apply to and a pre-existing 0o644 store
    // stays at 0o644 forever. chmod-ing after every write closes that path too,
    // regardless of which of conf's internal write strategies ends up running.
    const setOnStore = this.store.set.bind(this.store);
    this.store.set = (...args) => {
      const result = setOnStore(...args);
      if (!isWindowsOS()) {
        try {
          fs.chmodSync(this.store.path, 0o600);
        } catch (err) {
          console.error(`Could not restrict permissions on ${this.store.path}:`, err);
        }
      }
      return result;
    };
  }

  /**
   * Validates and filters environments array, removing invalid entries
   * @param {Array} environments - Array of environment objects to validate
   * @returns {Array} - Array of valid environments
   */
  filterValidEnvironments(environments) {
    if (!Array.isArray(environments)) {
      return [];
    }

    return environments.filter((env) => {
      try {
        environmentSchema.validateSync(env);
        return true;
      } catch (error) {
        console.error('Invalid environment:', env);
        console.error(error);
        return false;
      }
    });
  }

  encryptGlobalEnvironmentVariables({ globalEnvironments }) {
    return globalEnvironments?.map((env) => {
      const variables = env.variables?.map((v) => ({
        ...v,
        value: v?.secret ? encryptStringSafe(valueToString(v.value)).value : v?.value
      })) || [];

      return {
        ...env,
        variables
      };
    });
  }

  decryptGlobalEnvironmentVariables({ globalEnvironments }) {
    return globalEnvironments?.map((env) => {
      const variables = env.variables?.map((v) => ({
        ...v,
        value: v?.secret ? parseValueByDataType(decryptStringSafe(v.value).value, v.dataType) : v?.value
      })) || [];

      return {
        ...env,
        variables
      };
    });
  }

  getGlobalEnvironments() {
    let globalEnvironments = this.store.get('environments', []);

    // Previously, a bug caused environment variables to be saved without a type.
    // Since that issue is now fixed, this code ensures that anyone who imported
    // data before the fix will have the missing types added retroactively.
    globalEnvironments?.forEach((env) => {
      env?.variables?.forEach((v) => {
        if (!v.type) {
          v.type = 'text';
        }
        if (v.dataType && v.dataType !== 'string' && !v.secret) {
          v.value = parseValueByDataType(v.value, v.dataType);
        }
      });
    });

    globalEnvironments = this.filterValidEnvironments(globalEnvironments);

    globalEnvironments = this.decryptGlobalEnvironmentVariables({ globalEnvironments });

    return globalEnvironments;
  }

  getActiveGlobalEnvironmentUid() {
    return this.store.get('activeGlobalEnvironmentUid', null);
  }

  setActiveGlobalEnvironmentUid(uid) {
    return this.store.set('activeGlobalEnvironmentUid', uid);
  }

  getActiveGlobalEnvironmentUidForWorkspace(workspacePath) {
    if (!workspacePath) return undefined;
    const key = posixifyPath(workspacePath);
    const mapping = this.store.get('activeGlobalEnvironmentUidByWorkspace', {});
    if (key in mapping) {
      return mapping[key];
    }
    return undefined;
  }

  setActiveGlobalEnvironmentUidForWorkspace(workspacePath, uid) {
    if (!workspacePath) return;
    const key = posixifyPath(workspacePath);
    const mapping = this.store.get('activeGlobalEnvironmentUidByWorkspace', {});
    mapping[key] = uid || null;
    this.store.set('activeGlobalEnvironmentUidByWorkspace', mapping);
  }

  removeActiveGlobalEnvironmentUidForWorkspace(workspacePath) {
    if (!workspacePath) return;
    const key = posixifyPath(workspacePath);
    const mapping = this.store.get('activeGlobalEnvironmentUidByWorkspace', {});
    delete mapping[key];
    this.store.set('activeGlobalEnvironmentUidByWorkspace', mapping);
  }

  setGlobalEnvironments(globalEnvironments) {
    globalEnvironments = this.filterValidEnvironments(globalEnvironments);

    globalEnvironments = this.encryptGlobalEnvironmentVariables({ globalEnvironments });
    return this.store.set('environments', globalEnvironments);
  }

  addGlobalEnvironment({ uid, name, variables = [], color, extends: inheritedGlobalEnvironmentName }) {
    let globalEnvironments = this.getGlobalEnvironments();
    const existingEnvironment = globalEnvironments.find((env) => env?.name == name);
    if (existingEnvironment) {
      throw new Error('Environment with the same name already exists');
    }
    globalEnvironments.push({
      uid,
      name,
      variables,
      color,
      extends: inheritedGlobalEnvironmentName
    });
    this.setGlobalEnvironments(globalEnvironments);
  }

  saveGlobalEnvironment({ environmentUid: globalEnvironmentUid, variables, color, extends: inheritedGlobalEnvironmentName }) {
    let globalEnvironments = this.getGlobalEnvironments();
    const environment = globalEnvironments.find((env) => env?.uid == globalEnvironmentUid);
    globalEnvironments = globalEnvironments.filter((env) => env?.uid !== globalEnvironmentUid);
    if (environment) {
      environment.variables = variables;
      if (color !== undefined) {
        environment.color = color;
      }
      if (inheritedGlobalEnvironmentName !== undefined) {
        environment.extends = inheritedGlobalEnvironmentName;
      }
    }
    globalEnvironments.push(environment);
    this.setGlobalEnvironments(globalEnvironments);
  }

  renameGlobalEnvironment({ environmentUid: globalEnvironmentUid, name }) {
    let globalEnvironments = this.getGlobalEnvironments();
    const environment = globalEnvironments.find((env) => env?.uid == globalEnvironmentUid);
    globalEnvironments = globalEnvironments.filter((env) => env?.uid !== globalEnvironmentUid);
    if (environment) {
      const oldName = environment.name;
      environment.name = name;
      globalEnvironments.forEach((env) => {
        if (env?.extends === oldName) {
          env.extends = name;
        }
      });
    }
    globalEnvironments.push(environment);
    this.setGlobalEnvironments(globalEnvironments);
  }

  copyGlobalEnvironment({ uid, name, variables }) {
    let globalEnvironments = this.getGlobalEnvironments();
    globalEnvironments.push({
      uid,
      name,
      variables
    });
    this.setGlobalEnvironments(globalEnvironments);
  }

  selectGlobalEnvironment({ environmentUid: globalEnvironmentUid }) {
    let globalEnvironments = this.getGlobalEnvironments();
    const environment = globalEnvironments.find((env) => env?.uid == globalEnvironmentUid);
    if (environment) {
      this.setActiveGlobalEnvironmentUid(globalEnvironmentUid);
    } else {
      this.setActiveGlobalEnvironmentUid(null);
    }
  }

  deleteGlobalEnvironment({ environmentUid }) {
    let globalEnvironments = this.getGlobalEnvironments();
    let activeGlobalEnvironmentUid = this.getActiveGlobalEnvironmentUid();
    globalEnvironments = globalEnvironments.filter((env) => env?.uid !== environmentUid);
    if (environmentUid == activeGlobalEnvironmentUid) {
      this.setActiveGlobalEnvironmentUid(null);
    }
    this.setGlobalEnvironments(globalEnvironments);
  }

  saveGlobalEnvironmentExtends({ environmentUid, extends: inheritedGlobalEnvironmentName }) {
    let globalEnvironments = this.getGlobalEnvironments();
    const environment = globalEnvironments.find((env) => env?.uid == environmentUid);
    if (environment) {
      if (inheritedGlobalEnvironmentName) {
        environment.extends = inheritedGlobalEnvironmentName;
      } else {
        delete environment.extends;
      }
    }
    this.setGlobalEnvironments(globalEnvironments);
  }

  updateGlobalEnvironmentColor({ environmentUid, color }) {
    let globalEnvironments = this.getGlobalEnvironments();
    const environment = globalEnvironments.find((env) => env?.uid == environmentUid);
    if (environment) {
      environment.color = color;
    }
    this.setGlobalEnvironments(globalEnvironments);
  }
}

const globalEnvironmentsStore = new GlobalEnvironmentsStore();

module.exports = {
  globalEnvironmentsStore
};
