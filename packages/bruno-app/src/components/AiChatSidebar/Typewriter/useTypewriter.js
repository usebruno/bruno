import { useEffect, useRef, useState } from 'react';
import { CPS, MAX_DT, advance, countChars, glideStep, flushDeadlineMs } from './pacing';

// How far each message has been typed. After switching tabs or popping out/docking (remount), typing resumes
// from where it stopped instead of restarting or jumping ahead.
const progress = new Map();
const flushers = new Set();

export const hasTypewriterProgress = (id) => progress.has(id);

// When the user presses Stop or sends a new message, finish the current typing immediately.
export const flushTypewriters = () => flushers.forEach((flush) => flush());

const resumeShown = (id, text) => {
  const saved = progress.get(id);
  return saved ? text.slice(0, Math.min(saved.length, text.length)) : '';
};

// Follow: glide down smoothly only while the user hasn't scrolled up (followRef is true). Returns whether more gliding is needed.
const glide = (element, followRef) => {
  if (!element || !followRef.current) return false;
  const gap = element.scrollHeight - element.scrollTop - element.clientHeight;
  if (gap <= 0) return false;
  element.scrollTop += glideStep(gap);
  return gap > 1;
};

/**
 * Releases the full text received from the backend (text) at a fixed rate and returns the part shown so far.
 * Text arriving from the network only goes into `text` and is never rendered directly.
 */
export const useTypewriter = ({ id, text, done, animate, scrollRef, followRef, rootRef }) => {
  const [stored, setStored] = useState(() => (animate ? resumeShown(id, text) : text));
  // Streamed text only grows at the end; if it doesn't match (e.g. the final content differs), show the full text.
  const shown = animate && text.startsWith(stored) ? stored : text;
  const typing = animate && (!done || shown.length < text.length);

  const shownRef = useRef(shown);
  const textRef = useRef(text);
  const doneRef = useRef(done);
  const wakeRef = useRef(null);
  const flushRef = useRef(null);

  useEffect(() => {
    shownRef.current = shown;
    textRef.current = text;
    doneRef.current = done;
    if (wakeRef.current) wakeRef.current();
  });

  useEffect(() => {
    if (!animate) return undefined;
    // A popout window is a separate document, so timers and visibility must use its own window.
    const win = (rootRef.current && rootRef.current.ownerDocument.defaultView) || window;
    const loop = { raf: null, timeout: null, carry: 0, last: 0, flush: false, step: null };

    // Track whether rAF or setTimeout is in use: their ids can collide, so one must not cancel the other.
    const cancel = () => {
      if (loop.raf !== null) win.cancelAnimationFrame(loop.raf);
      if (loop.timeout !== null) win.clearTimeout(loop.timeout);
      loop.raf = null;
      loop.timeout = null;
    };

    // Browsers throttle timers in hidden pages, but elapsed real time is still what's settled, so the rate is unchanged.
    const schedule = () => {
      if (loop.raf !== null || loop.timeout !== null) return;
      if (win.document.hidden) {
        loop.timeout = win.setTimeout(() => {
          loop.timeout = null;
          loop.step();
        }, 30);
      } else {
        loop.raf = win.requestAnimationFrame(() => {
          loop.raf = null;
          loop.step();
        });
      }
    };

    const tick = () => {
      const now = win.performance.now();
      const dt = Math.min(MAX_DT, Math.max(0, (now - loop.last) / 1000));
      loop.last = now;

      const full = textRef.current;
      let current = shownRef.current;
      if (!full.startsWith(current)) current = full;

      if (loop.flush) {
        current = full;
      } else if (current.length < full.length) {
        loop.carry += CPS * dt;
        const count = Math.floor(loop.carry);
        loop.carry -= count;
        if (count > 0) current = full.slice(0, advance(full, current.length, count));
      }

      if (current !== shownRef.current) {
        shownRef.current = current;
        setStored(current);
      }
      progress.set(id, { length: current.length });

      const moreToGlide = glide(scrollRef.current, followRef);
      const drained = current.length >= full.length;
      if (drained && doneRef.current) {
        progress.delete(id);
        loop.flush = false;
        return;
      }
      // Stop once all text is shown and the view has glided to the bottom; wake restarts the loop when more text arrives.
      if (!drained || moreToGlide) schedule();
    };
    loop.step = tick;

    const wake = () => {
      if (loop.raf !== null || loop.timeout !== null) return;
      loop.last = win.performance.now();
      schedule();
    };
    const flush = () => {
      loop.flush = true;
      cancel();
      loop.last = win.performance.now();
      schedule();
    };
    // A visibility change only switches between rAF and timers; it doesn't change the rate.
    const handleVisibility = () => {
      cancel();
      schedule();
    };

    wakeRef.current = wake;
    flushRef.current = flush;
    flushers.add(flush);
    win.document.addEventListener('visibilitychange', handleVisibility);
    win.addEventListener('pagehide', flush);
    wake();

    return () => {
      cancel();
      flushers.delete(flush);
      win.document.removeEventListener('visibilitychange', handleVisibility);
      win.removeEventListener('pagehide', flush);
      wakeRef.current = null;
      flushRef.current = null;
    };
  }, [animate, id, rootRef, scrollRef, followRef]);

  // After the reply ends, wait for the remaining text to finish, with a safety timeout so it can never get stuck.
  useEffect(() => {
    if (!animate || !done) return undefined;
    const win = (rootRef.current && rootRef.current.ownerDocument.defaultView) || window;
    const remaining = countChars(textRef.current, shownRef.current.length);
    const timer = win.setTimeout(() => {
      if (flushRef.current) flushRef.current();
    }, flushDeadlineMs(remaining));
    return () => win.clearTimeout(timer);
  }, [animate, done, rootRef]);

  return { shown, typing };
};
