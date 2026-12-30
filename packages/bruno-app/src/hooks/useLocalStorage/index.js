import { useState, useEffect } from 'react';
import { getLocalStorageValue, setLocalStorageValue } from 'utils/common/localStorage';

export default function useLocalStorage(key, defaultValue) {
  const [value, setValue] = useState(() => {
    try {
      const saved = getLocalStorageValue(key, null);
      if (saved !== null) {
        return JSON.parse(saved);
      }
      return defaultValue;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    const rawValue = JSON.stringify(value);
    setLocalStorageValue(key, rawValue);
  }, [key, value]);

  return [value, setValue];
}
