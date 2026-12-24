import * as React from 'react';
import { ReactNode } from 'react';
import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import {
  INDEXDB_KEY_PREFIX,
  removeIndexdbKeysByPrefix,
  isIndexdbScopeLoaded,
  loadIndexdbScope,
  releaseIndexdbScope,
  retainIndexdbScope
} from 'utils/common/indexdbStorage';

export const ScopedPersistedContext = createContext<string>('');

export function usePersistenceScope(): string {
  return useContext(ScopedPersistedContext);
}

const getScopePrefix = (scope: string) => `${INDEXDB_KEY_PREFIX}${scope}::`;

export function ScopedPersistenceProvider({ scope, children }: { scope: string; children: ReactNode }) {
  const prefix = scope ? getScopePrefix(scope) : null;
  const [loadedPrefix, setLoadedPrefix] = useState<string | null>(null);
  const isLoaded = !prefix || loadedPrefix === prefix || isIndexdbScopeLoaded(prefix);

  useLayoutEffect(() => {
    if (prefix) retainIndexdbScope(prefix);
  }, [prefix]);

  useEffect(() => {
    if (!prefix) return;
    let isActive = true;
    if (!isIndexdbScopeLoaded(prefix)) {
      loadIndexdbScope(prefix).then(() => {
        if (isActive) setLoadedPrefix(prefix);
      });
    }
    return () => {
      isActive = false;
      releaseIndexdbScope(prefix);
    };
  }, [prefix]);

  return <ScopedPersistedContext.Provider value={scope}>{isLoaded ? children : null}</ScopedPersistedContext.Provider>;
}

export function clearPersistedScope(scope?: string) {
  removeIndexdbKeysByPrefix(scope ? getScopePrefix(scope) : INDEXDB_KEY_PREFIX);
}

const closedTabScopes = new Set<string>();

export function markTabScopesClosed(tabUids: string[]) {
  tabUids.forEach((tabUid) => closedTabScopes.add(tabUid));
}

type TabsState = { tabs: { tabs: { uid: string }[] } };

export function useClearClosedTabScopes() {
  const tabUids = useSelector((state: TabsState) => state.tabs.tabs.map((tab) => tab.uid), shallowEqual);

  useEffect(() => {
    closedTabScopes.forEach((tabUid) => {
      if (!tabUids.includes(tabUid)) {
        clearPersistedScope(tabUid);
      }
      closedTabScopes.delete(tabUid);
    });
  }, [tabUids]);
}