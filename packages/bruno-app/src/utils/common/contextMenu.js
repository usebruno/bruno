/**
 * Returns the viewport point of a `contextmenu` event, or `undefined` when the event was not
 * triggered by a pointer.
 *
 * Keyboard-invoked context menus (the Menu key or Shift+F10) report `clientX` / `clientY` as 0,
 * 0 because no pointer is involved. Returning `undefined` lets the menu fall back to its trigger
 * element instead of opening in the top-left corner of the window.
 *
 * @param {MouseEvent} event
 * @returns {{ x: number, y: number } | undefined}
 */
export const getContextMenuPosition = (event) => {
  if (!event || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
    return undefined;
  }

  if (event.clientX === 0 && event.clientY === 0) {
    return undefined;
  }

  return { x: event.clientX, y: event.clientY };
};
