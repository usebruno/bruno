import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePersistenceScope } from './PersistedScopeProvider';
import { getLocalStorageValue, setLocalStorageValue } from 'utils/common/localStorage';
import { VIEW_STATE_PREFIX, getViewState, setViewState } from 'utils/common/viewStateStore';

type Options<T> = {
  key: string;
  default: T;
};

const readPersisted = (storageKey: string): unknown => {
  if (storageKey.startsWith(VIEW_STATE_PREFIX)) return getViewState(storageKey);
  const raw = getLocalStorageValue(storageKey, null);
  return raw === null ? undefined : JSON.parse(raw);
};

const writePersisted = (storageKey: string, value: unknown) => {
  if (storageKey.startsWith(VIEW_STATE_PREFIX)) {
    setViewState(storageKey, value);
  } else {
    setLocalStorageValue(storageKey, JSON.stringify(value));
  }
};

export { ScopedPersistenceProvider as PersistedScopeProvider, clearPersistedScope } from './PersistedScopeProvider';

export function usePersistedState<T>(options: Options<T>): [T, Dispatch<SetStateAction<T>>] {
  const scope = usePersistenceScope();
  const storageKey = scope ? `persisted::${scope}::${options.key}` : options.key;

  const [state, setState] = useState<T>(() => {
    try {
      const parsed = readPersisted(storageKey);
      if (parsed !== undefined) return parsed as T;
    } catch {}
    return options.default ?? undefined;
  });

  // Re-read from localStorage when storageKey changes (e.g. React reuses component instance with different data)
  const prevKeyRef = useRef(storageKey);
  useEffect(() => {
    if (prevKeyRef.current === storageKey) return;
    prevKeyRef.current = storageKey;
    try {
      const parsed = readPersisted(storageKey);
      if (parsed !== undefined) {
        setState(parsed as T);
        return;
      }
    } catch {}
    setState(options.default ?? undefined);
  }, [storageKey]);

  const onSet = useCallback(
    (value: T | ((prev: T) => T)) => {
      let _next: T;
      if (typeof value === 'function') {
        setState((prev) => {
          _next = (value as (prev: T) => T)(prev);
          writePersisted(storageKey, _next);
          return _next;
        });
      } else {
        _next = value;
        setState(_next);
        writePersisted(storageKey, _next);
      }
    },
    [storageKey]
  );

  return [state, onSet];
}
