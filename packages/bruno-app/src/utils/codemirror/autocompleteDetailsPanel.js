export const DETAILS_GAP_PX = 4;
const DETAILS_MIN_STACKED_HEIGHT_PX = 96;

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

/** A strip of the viewport running from `edge` down to the viewport's bottom. */
const slotBelow = (edge) => ({ edge, downward: true, space: window.innerHeight - edge - 2 * DETAILS_GAP_PX });

/** A strip of the viewport running from `edge` up to the viewport's top. */
const slotAbove = (edge) => ({ edge, downward: false, space: edge - 2 * DETAILS_GAP_PX });

/**
 * The strip to stack the panel in: past the list's far edge from the cursor, unless that is cramped
 * and the cursor's other side is roomier. Neither strip covers the line being typed.
 * @param {DOMRect} list - The hint list's box
 * @param {{ top: number, bottom: number }} cursor - The cursor's box
 */
const getStackedSlot = (list, cursor) => {
  // show-hint opens the list below the cursor, or above it when the list doesn't fit below.
  const listBelow = list.top >= cursor.top;
  const pastList = listBelow ? slotBelow(list.bottom) : slotAbove(list.top);
  const acrossCursor = listBelow ? slotAbove(cursor.top) : slotBelow(cursor.bottom);

  const pastListIsRoomy = pastList.space >= DETAILS_MIN_STACKED_HEIGHT_PX || pastList.space >= acrossCursor.space;
  return pastListIsRoomy ? pastList : acrossCursor;
};

/**
 * Stacks the panel in `slot` at full width, aligned with the list's left edge, capped to the slot's
 * height so longer docs scroll.
 */
const placeStacked = (panel, { list, width, slot }) => {
  const height = Math.min(panel.offsetHeight, slot.space);
  const top = slot.downward ? slot.edge + DETAILS_GAP_PX : slot.edge - DETAILS_GAP_PX - height;

  panel.style.maxHeight = `${slot.space}px`;
  panel.style.left = `${clamp(list.left, DETAILS_GAP_PX, window.innerWidth - width - DETAILS_GAP_PX)}px`;
  panel.style.top = `${Math.max(DETAILS_GAP_PX, top)}px`;
};

/**
 * Places the panel beside the list, level with the highlighted row: on the right when it fits,
 * else on the left when it fits, else on the roomier side, narrowed to that side's space.
 */
const placeBeside = (panel, { list, rowTop, width, spaceRight, spaceLeft, maxHeight }) => {
  const fitsRight = width <= spaceRight;
  const fitsLeft = width <= spaceLeft;
  const onRight = fitsRight || (!fitsLeft && spaceRight >= spaceLeft);

  const panelWidth = Math.min(width, onRight ? spaceRight : spaceLeft);
  if (panelWidth < width) {
    panel.style.width = `${panelWidth}px`;
  }
  // Read after narrowing, since the docs wrap taller in a narrower panel.
  const height = Math.min(panel.offsetHeight, maxHeight);
  const left = onRight ? list.right + DETAILS_GAP_PX : list.left - DETAILS_GAP_PX - panelWidth;

  panel.style.maxHeight = `${maxHeight}px`;
  panel.style.left = `${clamp(left, DETAILS_GAP_PX, window.innerWidth - panelWidth - DETAILS_GAP_PX)}px`;
  panel.style.top = `${clamp(rowTop, DETAILS_GAP_PX, window.innerHeight - height - DETAILS_GAP_PX)}px`;
};

/**
 * Places the detail panel right or left of the hint list, else stacked above or below it without
 * covering the line being typed. Ignores the panel's height so placement stays consistent.
 * @param {HTMLElement} panel
 * @param {HTMLElement} row - The highlighted hint row
 * @param {{ top: number, bottom: number }} cursor - The cursor's box, in viewport coordinates
 */
export const positionDetailsPanel = (panel, row, cursor) => {
  const list = row.parentNode.getBoundingClientRect();
  const width = panel.offsetWidth;
  const maxHeight = window.innerHeight - 2 * DETAILS_GAP_PX;
  const spaceRight = window.innerWidth - list.right - 2 * DETAILS_GAP_PX;
  const spaceLeft = list.left - 2 * DETAILS_GAP_PX;
  const spaceBeside = Math.max(spaceRight, spaceLeft);
  const slot = getStackedSlot(list, cursor);

  // Stack only when the panel would have to narrow beside the list and stacking shows more of it.
  const fitsBeside = width <= spaceBeside;
  const stackShowsMore = slot.space >= DETAILS_MIN_STACKED_HEIGHT_PX || slot.space * width > spaceBeside * maxHeight;

  if (!fitsBeside && stackShowsMore) {
    placeStacked(panel, { list, width, slot });
  } else {
    const rowTop = row.getBoundingClientRect().top;
    placeBeside(panel, { list, rowTop, width, spaceRight, spaceLeft, maxHeight });
  }
};
