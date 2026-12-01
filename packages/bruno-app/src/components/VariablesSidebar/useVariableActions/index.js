import { useCallback, useMemo } from 'react';
import { useDispatch, useStore } from 'react-redux';
import toast from 'react-hot-toast';
import { parseValueByDataType } from '@usebruno/common/utils';
import { updateVariableInScope } from 'providers/ReduxStore/slices/collections/actions';
import { appSetRuntimeVariable, deleteRuntimeVariable, runtimeVariablesUpdateEvent } from 'providers/ReduxStore/slices/collections';
import { buildScopeInfo, inferDataTypeFromText } from 'utils/variables';
import { findCollectionByUid, findItemInCollection } from 'utils/collections';
import { SCOPES } from '../constants';

const buildRowScopeInfo = (section, row, collection, dataType) => {
  switch (section.scope) {
    case SCOPES.REQUEST:
      return { type: 'request', data: { item: section.owner, variable: row.variable, dataType } };
    case SCOPES.FOLDER:
      return { type: 'folder', data: { folder: section.owner, variable: row.variable, dataType } };
    case SCOPES.COLLECTION:
      return { type: 'collection', data: { collection, variable: row.variable, dataType } };
    case SCOPES.ENVIRONMENT:
      return { type: 'environment', data: { environment: section.owner, secret: row.variable.secret, dataType } };
    case SCOPES.GLOBAL:
      return { type: 'global', data: { secret: row.variable.secret, dataType } };
    default:
      return null;
  }
};

const useVariableActions = ({ collectionUid, itemUid }) => {
  const dispatch = useDispatch();
  const store = useStore();

  const getCollection = useCallback(
    () => findCollectionByUid(store.getState().collections.collections, collectionUid),
    [store, collectionUid]
  );

  const persist = useCallback((name, text, scopeInfo) => (
    dispatch(updateVariableInScope(name, text, scopeInfo, collectionUid)).catch((error) => {
      toast.error(error?.message || 'Failed to save the variable');
    })
  ), [dispatch, collectionUid]);

  const saveValue = useCallback((section, row, text, dataType) => {
    if (section.scope === SCOPES.RUNTIME) {
      dispatch(appSetRuntimeVariable({ collectionUid, key: row.name, value: parseValueByDataType(text, dataType) }));
      return;
    }
    persist(row.name, text, buildRowScopeInfo(section, row, getCollection(), dataType));
  }, [dispatch, persist, collectionUid, getCollection]);

  const clearValue = useCallback((section, row) => {
    if (section.scope === SCOPES.RUNTIME) {
      dispatch(deleteRuntimeVariable({ collectionUid, key: row.name }));
      return;
    }
    persist(row.name, '', buildRowScopeInfo(section, row, getCollection(), undefined));
  }, [dispatch, persist, collectionUid, getCollection]);

  const clearRuntimeVariables = useCallback(() => {
    dispatch(runtimeVariablesUpdateEvent({ collectionUid, runtimeVariables: {} }));
  }, [dispatch, collectionUid]);

  const defineVariable = useCallback((name, text, scopeType) => {
    const collection = getCollection();
    const scopeInfo = buildScopeInfo({
      scopeType,
      state: store.getState(),
      collection,
      item: itemUid ? findItemInCollection(collection, itemUid) : null,
      variableName: name,
      dataType: inferDataTypeFromText(text)
    });
    persist(name, text, scopeInfo);
  }, [store, persist, getCollection, itemUid]);

  return useMemo(
    () => ({ saveValue, clearValue, clearRuntimeVariables, defineVariable }),
    [saveValue, clearValue, clearRuntimeVariables, defineVariable]
  );
};

export default useVariableActions;
