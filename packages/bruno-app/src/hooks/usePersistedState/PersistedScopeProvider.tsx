import * as React from 'react';
import { ReactNode } from 'react';
import { createContext, useContext } from 'react';
import { getLocalStorageKeys, removeLocalStorageValue } from 'utils/common/localStorage';

export const ScopedPersistedContext = createContext<string>('');

export function usePersistenceScope(): string {
  return useContext(ScopedPersistedContext);
}

export function ScopedPersistenceProvider({ scope, children }: { scope: string; children: ReactNode }) {
  return <ScopedPersistedContext.Provider value={scope}>{children}</ScopedPersistedContext.Provider>;
}

export function clearPersistedScope(scope: string) {
  const prefix = scope ? `persisted::${scope}::` : 'persisted::';
  getLocalStorageKeys()
    .filter((k) => k.startsWith(prefix))
    .forEach((k) => removeLocalStorageValue(k));
}