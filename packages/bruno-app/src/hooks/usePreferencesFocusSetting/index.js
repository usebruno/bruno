import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { clearPreferencesFocusSetting } from 'providers/ReduxStore/slices/app';

/** Scroll a Preferences setting into view and focus it when a focus request targets it. */
export const usePreferencesFocusSetting = (settingId) => {
  const dispatch = useDispatch();
  const requestedAt = useSelector((state) => {
    const request = state.app.preferencesFocusSetting;
    return request?.settingId === settingId ? request.requestedAt : null;
  });

  return useCallback((node) => {
    if (!node || !requestedAt) return;

    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.querySelector('input')?.focus({ preventScroll: true });

    dispatch(clearPreferencesFocusSetting());
  }, [dispatch, requestedAt]);
};

export default usePreferencesFocusSetting;
