const { StringDecoder } = require('string_decoder');

const LINE_BREAK = /\r\n|\n|\r/;

/**
 * Splits a text/event-stream into events, following
 * https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation
 *
 * Network chunks do not line up with events: one chunk can hold several events, and one event
 * can span several chunks, so incomplete lines are kept until the next chunk arrives.
 */
const createSseEventParser = () => {
  const decoder = new StringDecoder('utf8');
  let pendingText = '';
  let isFirstText = true;
  let skipLeadingLineFeed = false;
  let dataLines = [];
  let eventType = '';

  const takeEvent = () => {
    let event = null;
    if (dataLines.length) {
      event = { data: dataLines.join('\n') };
      if (eventType) event.event = eventType;
    }
    dataLines = [];
    eventType = '';
    return event;
  };

  const readLine = (line, events) => {
    if (line === '') {
      const event = takeEvent();
      if (event) events.push(event);
      return;
    }
    if (line.startsWith(':')) return;

    const colonIndex = line.indexOf(':');
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    const value = colonIndex === -1 ? '' : line.slice(colonIndex + 1).replace(/^ /, '');

    if (field === 'data') dataLines.push(value);
    if (field === 'event') eventType = value;
  };

  const readText = (text) => {
    if (isFirstText && text) {
      text = text.replace(/^﻿/, '');
      isFirstText = false;
    }

    // A \r that ended the previous chunk may be the first half of a \r\n split across chunks
    if (text) {
      if (skipLeadingLineFeed && text.startsWith('\n')) text = text.slice(1);
      skipLeadingLineFeed = text.endsWith('\r');
    }

    const lines = text.split(LINE_BREAK);
    pendingText = lines.pop();

    const events = [];
    lines.forEach((line) => readLine(line, events));
    return events;
  };

  const parse = (chunk) => {
    const text = decoder.write(chunk);
    if (!/[\r\n]/.test(text)) {
      pendingText += text;
      return [];
    }
    return readText(pendingText + text);
  };

  const end = () => {
    const events = readText(pendingText + decoder.end());
    if (pendingText) readLine(pendingText, events);
    pendingText = '';

    const lastEvent = takeEvent();
    if (lastEvent) events.push(lastEvent);
    return events;
  };

  return { parse, end };
};

module.exports = { createSseEventParser };
