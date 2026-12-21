export const MIN_RECT_SIZE = 10;
export const SNAPSHOT_RECT_STORAGE_KEY = 'bruno-request-snapshot-rect';

export function getViewportBounds() {
  return {
    x: 0,
    y: 0,
    w: window.innerWidth,
    h: window.innerHeight,
    width: window.innerWidth,
    height: window.innerHeight
  };
}

/**
 * Clamp a rectangle to bounds (CSS px). Bounds may use w/h or width/height.
 */
export function clampRect(rect, bounds) {
  const bX = bounds?.x ?? 0;
  const bY = bounds?.y ?? 0;
  const bW = bounds?.w ?? bounds?.width ?? 0;
  const bH = bounds?.h ?? bounds?.height ?? 0;

  let { x, y, width, height } = rect;

  if (x < bX) {
    width += bX - x;
    x = bX;
  }
  if (y < bY) {
    height += bY - y;
    y = bY;
  }
  if (x + width > bX + bW) {
    width = bX + bW - x;
  }
  if (y + height > bY + bH) {
    height = bY + bH - y;
  }

  width = Math.max(MIN_RECT_SIZE, width);
  height = Math.max(MIN_RECT_SIZE, height);

  if (x + width > bX + bW) {
    x = Math.max(bX, bX + bW - width);
  }
  if (y + height > bY + bH) {
    y = Math.max(bY, bY + bH - height);
  }

  return { x, y, width, height };
}

export function isValidStoredRect(rect) {
  if (!rect || typeof rect !== 'object') {
    return false;
  }
  const { x, y, width, height } = rect;
  return [x, y, width, height].every((n) => typeof n === 'number' && Number.isFinite(n))
    && width >= MIN_RECT_SIZE
    && height >= MIN_RECT_SIZE;
}

export function loadLastRect() {
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_RECT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    const rect = {
      x: parsed.x,
      y: parsed.y,
      width: parsed.width ?? parsed.w,
      height: parsed.height ?? parsed.h
    };
    return isValidStoredRect(rect) ? rect : null;
  } catch {
    return null;
  }
}

export function saveLastRect(rect) {
  const payload = {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    orientation: window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait'
  };
  window.localStorage.setItem(SNAPSHOT_RECT_STORAGE_KEY, JSON.stringify(payload));
}

export function computeDefaultRect() {
  const queryUrlBar = document.querySelector('.query-url-wrapper');
  const requestPane = document.querySelector('.request-pane');
  const responsePane = document.querySelector('.response-pane');

  const rects = [];
  if (queryUrlBar) rects.push(queryUrlBar.getBoundingClientRect());
  if (requestPane) rects.push(requestPane.getBoundingClientRect());
  if (responsePane) rects.push(responsePane.getBoundingClientRect());

  const bounds = getViewportBounds();

  if (!rects.length) {
    return clampRect({
      x: 0,
      y: 0,
      width: bounds.w,
      height: bounds.h
    }, bounds);
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.left);
    minY = Math.min(minY, r.top);
    maxX = Math.max(maxX, r.right);
    maxY = Math.max(maxY, r.bottom);
  }

  return clampRect({
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY
  }, bounds);
}

const HANDLE_DELTAS = {
  n: (dx, dy) => ({ x: 0, y: dy, width: 0, height: -dy }),
  s: (dx, dy) => ({ x: 0, y: 0, width: 0, height: dy }),
  e: (dx, dy) => ({ x: 0, y: 0, width: dx, height: 0 }),
  w: (dx, dy) => ({ x: dx, y: 0, width: -dx, height: 0 }),
  ne: (dx, dy) => ({ x: 0, y: dy, width: dx, height: -dy }),
  nw: (dx, dy) => ({ x: dx, y: dy, width: -dx, height: -dy }),
  se: (dx, dy) => ({ x: 0, y: 0, width: dx, height: dy }),
  sw: (dx, dy) => ({ x: dx, y: 0, width: -dx, height: dy })
};

export function resizeRectByHandle(startRect, handle, dx, dy, bounds) {
  const delta = HANDLE_DELTAS[handle];
  if (!delta) {
    return startRect;
  }
  const { x: dX, y: dY, width: dW, height: dH } = delta(dx, dy);
  return clampRect({
    x: startRect.x + dX,
    y: startRect.y + dY,
    width: startRect.width + dW,
    height: startRect.height + dH
  }, bounds);
}

export function moveRect(startRect, dx, dy, bounds) {
  return clampRect({
    x: startRect.x + dx,
    y: startRect.y + dy,
    width: startRect.width,
    height: startRect.height
  }, bounds);
}
