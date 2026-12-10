import { detectOverflow } from '@popperjs/core';

const MIN_LIST_HEIGHT = 100;
const EDGE_GAP = 8;
const DEFAULT_OFFSET_DISTANCE = 10;

export const getFittedMaxHeight = ({ available, max }) =>
  Math.max(0, Math.min(max, available, Math.max(MIN_LIST_HEIGHT, available - EDGE_GAP)));

export const getAvailableListHeight = ({ space, distance, chrome }) => Math.floor(space) - distance - chrome;

export const getListSide = ({ below, above }) => (below < MIN_LIST_HEIGHT && above > below ? 'top' : 'bottom');

const getOffsetDistance = (state) => {
  const offset = state.orderedModifiers.find((modifier) => modifier.name === 'offset')?.options?.offset;
  return Array.isArray(offset) && Number.isFinite(offset[1]) ? offset[1] : DEFAULT_OFFSET_DISTANCE;
};

export const createFitToSpaceModifiers = (maxDropdownHeight) => [
  {
    name: 'fitToSpace',
    enabled: true,
    phase: 'main',
    requiresIfExists: ['offset'],
    fn: ({ state }) => {
      const overflow = detectOverflow(state, { elementContext: 'reference' });
      const listbox = state.elements.popper.querySelector('[role="listbox"]');
      if (!listbox) {
        return;
      }
      const chrome = Math.max(0, state.rects.popper.height - listbox.offsetHeight);
      const distance = getOffsetDistance(state);
      const below = getAvailableListHeight({ space: -overflow.bottom, distance, chrome });
      const above = getAvailableListHeight({ space: -overflow.top, distance, chrome });
      const side = getListSide({ below, above });
      const maxHeight = getFittedMaxHeight({ available: side === 'top' ? above : below, max: maxDropdownHeight });
      listbox.style.maxHeight = `${maxHeight}px`;

      const [, alignment] = state.placement.split('-');
      const placement = alignment ? `${side}-${alignment}` : side;
      const height = Math.min(state.rects.popper.height, maxHeight + chrome);
      // Popper places the list from its height and side, so a change runs the modifiers once more.
      if (placement !== state.placement || height !== state.rects.popper.height) {
        state.placement = placement;
        state.rects.popper.height = height;
        state.reset = true;
      }
    }
  },
  { name: 'flip', enabled: false }
];
