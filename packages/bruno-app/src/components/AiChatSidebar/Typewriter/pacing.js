// Constants and pure helpers for steady-rate typing. The rate is fixed: it never speeds up with backlog
// and never dumps the remaining text at once.
export const CPS = 18;
// Longest elapsed time (seconds) settled in one tick, so resuming from sleep doesn't release a large chunk.
// Normal frame intervals are far below this.
export const MAX_DT = 1;
export const GLIDE_EASE = 0.22;

// Advances by characters (code points); indexes are UTF-16 offsets, so surrogate pairs (emoji) aren't split.
export const advance = (text, index, count) => {
  let i = index;
  for (let n = 0; n < count && i < text.length; n++) {
    i += text.codePointAt(i) > 0xffff ? 2 : 1;
  }
  return i;
};

export const countChars = (text, from) => {
  let count = 0;
  for (let i = from; i < text.length; count++) {
    i += text.codePointAt(i) > 0xffff ? 2 : 1;
  }
  return count;
};

export const glideStep = (gap) => Math.max(1, Math.ceil(gap * GLIDE_EASE));

// Safety timeout for flushing the remaining text after the reply ends. It only guards against getting stuck;
// normal typing finishes well before it.
export const flushDeadlineMs = (remainingChars) => (remainingChars / CPS) * 1250 + 4000;

// A tool-call group appears at its position in the full text: hidden until typing reaches it, fixed afterwards.
export const paceTimeline = (parts, shownLength) => {
  const paced = [];
  let position = 0;
  for (const part of parts) {
    if (part.type === 'tools') {
      if (shownLength >= position) paced.push(part);
      continue;
    }
    const visible = part.content.slice(0, Math.max(0, shownLength - position));
    if (visible) paced.push({ ...part, content: visible });
    position += part.content.length;
  }
  return paced;
};
