import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { finishRecentTabCycle } from 'providers/ReduxStore/slices/tabs';
import { navigateRecentlyUsedTab } from 'providers/ReduxStore/slices/app';

export default function useRecentTabNavigation(enabled) {
  const dispatch = useDispatch();

  useEffect(() => {
    if (!enabled) return;

    const finish = () => dispatch(finishRecentTabCycle());
    const onKeyDown = (event) => {
      if (event.key !== 'Tab' || !event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest('.shortcut-input--editing')) return;
      // Capture before editors and Mousetrap so the shortcut also works while typing.
      event.preventDefault();
      event.stopPropagation();
      dispatch(navigateRecentlyUsedTab({ reverse: event.shiftKey }));
    };
    const onKeyUp = (event) => {
      if (event.key === 'Control') finish();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', finish);
    window.addEventListener('pointerdown', finish, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', finish);
      window.removeEventListener('pointerdown', finish, true);
      finish();
    };
  }, [dispatch, enabled]);
}
