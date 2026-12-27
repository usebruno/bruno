import { useCallback } from 'react';
import { getKeyBindingDisplayOS } from 'providers/Hotkeys/keyMappings';
import useKeybindingDisplayKeys from 'hooks/useKeybindingDisplayKeys';

const MENU_SHORTCUT_SEPARATORS = { mac: ' ', windows: '+', linux: '+' };

/**
 * Returns a function that maps an action ID (e.g. 'cloneItem') to its shortcut text for the current OS.
 * The text is '' while keybindings are disabled, so menus never show a shortcut that won't fire.
 *
 * Built on useKeybindingDisplayKeys, which owns the keybinding lookup; this hook only joins the keys.
 * To render each key as its own keycap, use useKeybindingDisplayKeys directly.
 */
function useKeybindingDisplayText() {
  const getKeybindingDisplayKeys = useKeybindingDisplayKeys();
  const os = getKeyBindingDisplayOS();
  const separator = MENU_SHORTCUT_SEPARATORS[os];

  return useCallback(
    (action) => getKeybindingDisplayKeys(action).join(separator),
    [getKeybindingDisplayKeys, separator]
  );
}

export default useKeybindingDisplayText;
