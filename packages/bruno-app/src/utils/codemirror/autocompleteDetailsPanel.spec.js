import { DETAILS_GAP_PX, positionDetailsPanel } from './autocompleteDetailsPanel';

const PANEL_WIDTH = 300;
const ROW_HEIGHT = 24;
const CURSOR_HEIGHT = 20;
const VIEWPORT_HEIGHT = 768;

const originalWidth = window.innerWidth;
const originalHeight = window.innerHeight;

const setViewport = (width, height) => {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true, writable: true });
};

const cursorLine = (cursorTop) => ({ top: cursorTop, bottom: cursorTop + CURSOR_HEIGHT });

/** Positions a panel against a stubbed hint list and returns the box it ends up occupying. */
const placePanel = ({ viewportWidth = 1024, listBox, rowTop, cursorTop, panelHeight = 200 }) => {
  setViewport(viewportWidth, VIEWPORT_HEIGHT);

  const panel = document.createElement('div');
  Object.defineProperty(panel, 'offsetWidth', { value: PANEL_WIDTH });
  Object.defineProperty(panel, 'offsetHeight', { value: panelHeight });

  const list = document.createElement('ul');
  const row = document.createElement('li');
  list.appendChild(row);
  list.getBoundingClientRect = () => listBox;
  row.getBoundingClientRect = () => ({ ...listBox, top: rowTop, bottom: rowTop + ROW_HEIGHT });

  positionDetailsPanel(panel, row, cursorLine(cursorTop));

  const left = parseFloat(panel.style.left);
  const top = parseFloat(panel.style.top);
  const maxHeight = parseFloat(panel.style.maxHeight);
  const width = panel.style.width ? parseFloat(panel.style.width) : PANEL_WIDTH;
  return { left, top, right: left + width, bottom: top + Math.min(panelHeight, maxHeight), maxHeight };
};

const expectClearOf = (box, listBox) => {
  const disjointX = box.right <= listBox.left || box.left >= listBox.right;
  const disjointY = box.bottom <= listBox.top || box.top >= listBox.bottom;
  expect(disjointX || disjointY).toBe(true);
};

const expectClearOfLine = (box, line) => {
  expect(box.bottom <= line.top || box.top >= line.bottom).toBe(true);
};

const expectInsideViewport = (box) => {
  expect(box.left).toBeGreaterThanOrEqual(DETAILS_GAP_PX);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth - DETAILS_GAP_PX);
  expect(box.top).toBeGreaterThanOrEqual(DETAILS_GAP_PX);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight - DETAILS_GAP_PX);
};

describe('positionDetailsPanel', () => {
  afterEach(() => setViewport(originalWidth, originalHeight));

  it('sits beside the list, level with the row, when there is room on the right', () => {
    const listBox = { left: 100, right: 400, top: 100, bottom: 400 };
    const rowTop = 150;
    const box = placePanel({ listBox, rowTop, cursorTop: 76 });

    expect(box.left).toBe(listBox.right + DETAILS_GAP_PX);
    expect(box.top).toBe(rowTop);
    expectClearOf(box, listBox);
    expectInsideViewport(box);
  });

  it('stacks below a list that opened below the cursor when neither side has room', () => {
    const listBox = { left: 100, right: 500, top: 100, bottom: 400 };
    const cursorTop = 76;
    const box = placePanel({ viewportWidth: 600, listBox, rowTop: 150, cursorTop });

    expect(box.left).toBe(listBox.left);
    expect(box.top).toBe(listBox.bottom + DETAILS_GAP_PX);
    expect(box.maxHeight).toBe(VIEWPORT_HEIGHT - listBox.bottom - 2 * DETAILS_GAP_PX);
    expectClearOf(box, listBox);
    expectClearOfLine(box, cursorLine(cursorTop));
    expectInsideViewport(box);
  });

  it('keeps off the cursor\'s side, whatever the docs\' height, even when that side is roomier', () => {
    const listBox = { left: 100, right: 500, top: 300, bottom: 600 };
    const cursorTop = 276;
    const placement = (panelHeight) => placePanel({ viewportWidth: 600, listBox, rowTop: 350, cursorTop, panelHeight });

    const shortDocs = placement(40);
    const longDocs = placement(250);

    expect({ top: shortDocs.top, maxHeight: shortDocs.maxHeight }).toEqual({ top: longDocs.top, maxHeight: longDocs.maxHeight });
    expect(longDocs.top).toBe(listBox.bottom + DETAILS_GAP_PX);
    expect(longDocs.maxHeight).toBe(VIEWPORT_HEIGHT - listBox.bottom - 2 * DETAILS_GAP_PX);
    expectClearOf(longDocs, listBox);
    expectClearOfLine(longDocs, cursorLine(cursorTop));
    expectInsideViewport(longDocs);
  });

  it('stacks above a list that opened above the cursor', () => {
    const listBox = { left: 100, right: 500, top: 400, bottom: 700 };
    const cursorTop = 710;
    const box = placePanel({ viewportWidth: 600, listBox, rowTop: 450, cursorTop });

    expect(box.left).toBe(listBox.left);
    expect(box.bottom).toBe(listBox.top - DETAILS_GAP_PX);
    expect(box.maxHeight).toBe(listBox.top - 2 * DETAILS_GAP_PX);
    expectClearOf(box, listBox);
    expectClearOfLine(box, cursorLine(cursorTop));
    expectInsideViewport(box);
  });

  it('stacks above the cursor line when a list below it leaves too little room under it', () => {
    const listBox = { left: 100, right: 500, top: 696, bottom: 726 };
    const cursorTop = 676;
    const box = placePanel({ viewportWidth: 600, listBox, rowTop: 696, cursorTop });

    expect(box.left).toBe(listBox.left);
    expect(box.bottom).toBe(cursorTop - DETAILS_GAP_PX);
    expect(box.maxHeight).toBe(cursorTop - 2 * DETAILS_GAP_PX);
    expectClearOf(box, listBox);
    expectClearOfLine(box, cursorLine(cursorTop));
    expectInsideViewport(box);
  });

  it('stacks below the cursor line when a list above it leaves too little room over it', () => {
    const listBox = { left: 100, right: 500, top: 10, bottom: 40 };
    const cursor = cursorLine(40);
    const box = placePanel({ viewportWidth: 600, listBox, rowTop: 10, cursorTop: cursor.top });

    expect(box.left).toBe(listBox.left);
    expect(box.top).toBe(cursor.bottom + DETAILS_GAP_PX);
    expect(box.maxHeight).toBe(VIEWPORT_HEIGHT - cursor.bottom - 2 * DETAILS_GAP_PX);
    expectClearOf(box, listBox);
    expectClearOfLine(box, cursor);
    expectInsideViewport(box);
  });

  it('narrows beside the list, without covering it, when neither the list nor the cursor leaves room to stack', () => {
    const listBox = { left: 100, right: 500, top: 100, bottom: 700 };
    const viewportWidth = 600;
    const rowTop = 150;
    const box = placePanel({ viewportWidth, listBox, rowTop, cursorTop: 76 });

    expect(box.left).toBe(listBox.right + DETAILS_GAP_PX);
    expect(box.right).toBe(viewportWidth - DETAILS_GAP_PX);
    expect(box.top).toBe(rowTop);
    expectClearOf(box, listBox);
    expectInsideViewport(box);
  });
});
