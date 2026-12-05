// Append-only rendering: already rendered content is kept as is and only new characters are attached
// at the end. Never rewriting innerHTML keeps animations uninterrupted and avoids flicker.
//
// Characters are fed one by one into a small streaming markdown parser: headings, bold, italics, inline code,
// lists and quotes become their elements as the text appears. The tags match the final markdown rendering,
// so swapping in the final layout when the reply ends barely changes anything.
// Less common syntax such as tables and links stays plain while typing and only changes with the final layout.
// Han characters get a different (transform-based) rise animation than other characters.
const HAN = /[㐀-鿿]/;
const BATCH_DELAY_STEP = 14;
const BATCH_DELAY_MAX = 160;
// Appending too much at once (e.g. a page that was hidden) skips the animation, to avoid creating thousands of spans.
const MAX_ANIMATED_BATCH = 40;

const settle = (event) => {
  const span = event.currentTarget;
  if (span.parentNode) span.replaceWith(span.ownerDocument.createTextNode(span.textContent));
};

const appendPlain = (element, text) => {
  const last = element.lastChild;
  if (last && last.nodeType === 3) last.appendData(text);
  else element.appendChild(element.ownerDocument.createTextNode(text));
};

const appendChar = (element, char, batch) => {
  if (!batch.animate || /\s/.test(char)) {
    appendPlain(element, char);
    return;
  }
  const span = element.ownerDocument.createElement('span');
  span.className = HAN.test(char) ? 'ch hz' : 'ch';
  span.style.animationDelay = `${Math.min(batch.index * BATCH_DELAY_STEP, BATCH_DELAY_MAX)}ms`;
  batch.index += 1;
  span.textContent = char;
  span.addEventListener('animationend', settle, { once: true });
  element.appendChild(span);
};

const freshParser = () => ({
  consumed: '',
  block: null,
  stack: [],
  list: null,
  lineBuffer: '',
  atLineStart: true,
  softBreak: false,
  pendingStar: false
});

export const createAppendState = () => ({ ...freshParser(), caret: null });

const container = (state) => (state.stack.length ? state.stack[state.stack.length - 1].element : state.block.inline);

const startBlock = (host, state, kind) => {
  const doc = host.ownerDocument;
  let element;
  let inline;
  if (kind === 'ul' || kind === 'ol') {
    if (!state.list || state.list.kind !== kind) {
      state.list = { kind, element: host.appendChild(doc.createElement(kind)) };
    }
    element = state.list.element.appendChild(doc.createElement('li'));
    inline = element;
  } else {
    state.list = null;
    if (kind === 'quote') {
      element = host.appendChild(doc.createElement('blockquote'));
      inline = element.appendChild(doc.createElement('p'));
    } else {
      element = host.appendChild(doc.createElement(kind));
      inline = element;
    }
  }
  state.block = { kind, element, inline };
  state.stack = [];
  state.softBreak = false;
  state.pendingStar = false;
};

const endBlock = (state) => {
  state.block = null;
  state.stack = [];
  state.softBreak = false;
  state.pendingStar = false;
};

const toggleInline = (host, state, kind) => {
  const open = state.stack.findIndex((entry) => entry.kind === kind);
  if (open >= 0) {
    state.stack.length = open;
    return;
  }
  const tag = { strong: 'strong', em: 'em', code: 'code' }[kind];
  const element = container(state).appendChild(host.ownerDocument.createElement(tag));
  state.stack.push({ kind, element });
};

// A line prefix (#, -, 1., > ...) must be complete before the block type is known; nothing is shown until then.
const classifyLinePrefix = (buffer) => {
  const match = buffer.match(/^(#{1,6}) $/);
  if (match) return { kind: `h${match[1].length}` };
  if (/^[-+*] $/.test(buffer)) return { kind: 'ul' };
  if (/^\d{1,3}\. $/.test(buffer)) return { kind: 'ol' };
  if (/^> $/.test(buffer)) return { kind: 'quote' };
  if (/^#{1,6}$/.test(buffer) || /^[-+*]$/.test(buffer) || /^\d{1,3}\.?$/.test(buffer) || /^>$/.test(buffer)) return null;
  return { kind: 'text' };
};

const emitText = (host, state, char, batch) => {
  if (!state.block) startBlock(host, state, 'p');
  if (state.softBreak) {
    if (state.block.kind !== 'h1' && !/^h\d$/.test(state.block.kind)) {
      container(state).appendChild(host.ownerDocument.createElement('br'));
    }
    state.softBreak = false;
  }
  const inCode = state.stack.some((entry) => entry.kind === 'code');
  if (!inCode && state.pendingStar) {
    state.pendingStar = false;
    if (char === '*') {
      toggleInline(host, state, 'strong');
      return;
    }
    const emOpen = state.stack.some((entry) => entry.kind === 'em');
    if (emOpen || !/\s/.test(char)) toggleInline(host, state, 'em');
    else appendChar(container(state), '*', batch);
  }
  if (char === '`') {
    toggleInline(host, state, 'code');
  } else if (char === '*' && !inCode) {
    state.pendingStar = true;
  } else {
    appendChar(container(state), char, batch);
  }
};

const feed = (host, state, char, batch) => {
  if (char === '\n') {
    if (state.atLineStart && state.lineBuffer === '') {
      endBlock(state);
      return;
    }
    if (state.lineBuffer) {
      // The line ended before the prefix was completed, so treat it as plain text.
      const pending = state.lineBuffer;
      state.lineBuffer = '';
      state.atLineStart = false;
      for (const c of pending) emitText(host, state, c, batch);
    }
    if (state.pendingStar && state.block) {
      state.pendingStar = false;
      if (state.stack.some((entry) => entry.kind === 'em')) toggleInline(host, state, 'em');
      else appendChar(container(state), '*', batch);
    }
    if (state.block && /^h\d$/.test(state.block.kind)) {
      endBlock(state);
    } else {
      state.softBreak = Boolean(state.block);
    }
    state.atLineStart = true;
    return;
  }

  if (state.atLineStart) {
    if (char === ' ' && state.lineBuffer === '') return;
    state.lineBuffer += char;
    const decision = classifyLinePrefix(state.lineBuffer);
    if (!decision) return;
    const pending = state.lineBuffer;
    state.lineBuffer = '';
    state.atLineStart = false;
    if (decision.kind === 'text') {
      for (const c of pending) emitText(host, state, c, batch);
    } else {
      startBlock(host, state, decision.kind);
    }
    return;
  }
  emitText(host, state, char, batch);
};

export const renderAppendOnly = (host, state, text, showCaret) => {
  const doc = host.ownerDocument;
  if (!state.caret) {
    state.caret = doc.createElement('span');
    state.caret.className = 'caret';
  }
  state.caret.remove();

  let animate = true;
  if (!text.startsWith(state.consumed)) {
    // Only start over when the text no longer matches what was rendered (the final content differs from the streamed text).
    host.textContent = '';
    Object.assign(state, freshParser());
    animate = false;
  }
  const added = text.slice(state.consumed.length);
  const view = doc.defaultView;
  const reduceMotion = Boolean(view && typeof view.matchMedia === 'function' && view.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const batch = { index: 0, animate: animate && !reduceMotion && Array.from(added).length <= MAX_ANIMATED_BATCH };
  for (const char of added) feed(host, state, char, batch);
  state.consumed = text;

  if (showCaret && state.block) state.block.element.appendChild(state.caret);
};
