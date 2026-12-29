import { useCallback } from 'react';
import { useSelector } from 'react-redux';
import { getKeyBindingDisplayKeysByOS, getKeyBindingDisplayOS } from 'providers/Hotkeys/keyMappings';

// Returns one label per shortcut key, or an empty list when keybindings are disabled.
function useKeybindingDisplayKeys() {
  const userKeyBindings = useSelector((state) => state.app.preferences?.keyBindings);
  const keybindingsEnabled = useSelector((state) => state.app.preferences?.keybindingsEnabled !== false);
  const os = getKeyBindingDisplayOS();

  return useCallback((action) => (
    keybindingsEnabled ? getKeyBindingDisplayKeysByOS(action, userKeyBindings, os) : []
  ), [keybindingsEnabled, userKeyBindings, os]);
}

export default useKeybindingDisplayKeys;
