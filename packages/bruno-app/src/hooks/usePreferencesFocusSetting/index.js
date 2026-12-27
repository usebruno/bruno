import { useCallback, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { clearPreferencesFocusSetting } from 'providers/ReduxStore/slices/app';

const FOCUS_FLASH_CLASS = 'setting-focus-flash';
const FOCUS_FLASH_DURATION = 2500;

/** Scroll a Preferences setting into view, focus it and flash it when a focus request targets it. */
export const usePreferencesFocusSetting = (settingId) => {
  const dispatch = useDispatch();
  const flashTimerRef = useRef(null);
  const requestedAt = useSelector((state) => {
    const request = state.app.preferencesFocusSetting;
    return request?.settingId === settingId ? request.requestedAt : null;
  });

  return useCallback((node) => {
    if (!node || !requestedAt) return;

    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.querySelector('input')?.focus({ preventScroll: true });

    clearTimeout(flashTimerRef.current);
    node.classList.remove(FOCUS_FLASH_CLASS);
    void node.offsetWidth;
    node.classList.add(FOCUS_FLASH_CLASS);
    flashTimerRef.current = setTimeout(() => node.classList.remove(FOCUS_FLASH_CLASS), FOCUS_FLASH_DURATION);

    dispatch(clearPreferencesFocusSetting());
  }, [dispatch, requestedAt]);
};

export default usePreferencesFocusSetting;
