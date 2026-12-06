import { prettifyHtmlString, formatResponse } from './index';

// Cover large HTML response formatting associated with Bruno issue #10073.
// Exercise compact, multiline and plain HTML inputs with a generous time budget.

// Whitespace and quote style are not guaranteed to survive formatting (attributes are re-serialised),
// so compare content with both stripped.
const normalize = (str) => str.replace(/[\s'"]+/g, '');

const buildRows = (count, withAttributes) => {
  const rows = [];
  for (let i = 0; i < count; i++) {
    rows.push(withAttributes
      ? `<div class="c${i} item" id="n${i}" data-a="1" data-b='two' title="t ${i}"><span class="s" data-x="${i}">v${i}</span></div>`
      : `<p>row ${i} lorem ipsum</p>`);
  }
  return rows;
};

const buildHtml = (count, { withAttributes = true, multiline = false } = {}) => {
  const sep = multiline ? '\n  ' : '';
  return `<html><body>${sep}${buildRows(count, withAttributes).join(sep)}${sep}</body></html>`;
};

// Roughly 1 MB of HTML. Before the fix this takes tens of seconds; afterwards well under a second.
const LARGE_ROW_COUNT = 8000;
const LARGE_TIME_BUDGET_MS = 5000;

describe('prettifyHtmlString', () => {
  describe('formatting behaviour', () => {
    it('should return non-string input unchanged', () => {
      expect(prettifyHtmlString(undefined)).toBeUndefined();
      expect(prettifyHtmlString(null)).toBeNull();
      expect(prettifyHtmlString(42)).toBe(42);
    });

    it('should indent nested elements onto separate lines', () => {
      const result = prettifyHtmlString('<html><body><div><p>hello</p></div></body></html>');
      const lines = result.split('\n');

      expect(lines.length).toBeGreaterThan(1);
      expect(lines[0].trim()).toBe('<html>');
      expect(result).toContain('<p>hello</p>');
      // nested elements are indented deeper than their parents
      const indentOf = (line) => line.length - line.trimStart().length;
      const bodyLine = lines.find((l) => l.includes('<body>'));
      const pLine = lines.find((l) => l.includes('<p>'));
      expect(indentOf(pLine)).toBeGreaterThan(indentOf(bodyLine));
    });

    it('should preserve double-quoted, single-quoted and bare attribute values', () => {
      const result = prettifyHtmlString('<div class="a b" data-x=\'1\' data-y=2 title="x > y">text</div>');

      expect(result).toContain('class="a b"');
      expect(result).toContain('title="x > y"');
      expect(result).toContain('text');
    });

    it('should keep every attribute of an element', () => {
      const attrs = Array.from({ length: 50 }, (_, i) => `a${i}="v${i}"`);
      const result = prettifyHtmlString(`<div ${attrs.join(' ')}>x</div>`);

      attrs.forEach((attr) => expect(result).toContain(attr));
    });

    it('should return the original string when the input cannot be parsed', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const input = 'this is not html at all';
        expect(prettifyHtmlString(input)).toBe(input);
      } finally {
        logSpy.mockRestore();
        errorSpy.mockRestore();
      }
    });

    it('should format small ordinary HTML with the same content', () => {
      const input = '<html><head><title>T</title></head><body><p class="x">hi</p></body></html>';
      const result = prettifyHtmlString(input);

      expect(normalize(result)).toBe(normalize(input));
    });
  });

  describe('large responses (issue #10073)', () => {
    const cases = [
      ['compact HTML with many attributes', { withAttributes: true, multiline: false }],
      ['multiline HTML with many attributes', { withAttributes: true, multiline: true }],
      ['HTML without attributes', { withAttributes: false, multiline: false }]
    ];

    it.each(cases)('should format %s correctly and within the time budget', (_name, options) => {
      const html = buildHtml(LARGE_ROW_COUNT, options);

      const start = Date.now();
      const result = prettifyHtmlString(html);
      const elapsed = Date.now() - start;

      // correctness: nothing lost, and the output is actually prettified
      expect(typeof result).toBe('string');
      expect(result.split('\n').length).toBeGreaterThan(LARGE_ROW_COUNT);
      expect(result).toContain(options.withAttributes ? `id="n${LARGE_ROW_COUNT - 1}"` : `row ${LARGE_ROW_COUNT - 1} lorem`);
      expect(normalize(result)).toBe(normalize(html));

      // regression guard: generous bound so normal CI variance does not cause flakes
      expect(elapsed).toBeLessThan(LARGE_TIME_BUDGET_MS);
    }, 60000);
  });
});

describe('formatResponse html mode', () => {
  it('should prettify a large HTML response with many attributes', () => {
    const html = buildHtml(LARGE_ROW_COUNT);
    const dataBuffer = Buffer.from(html).toString('base64');

    const start = Date.now();
    const result = formatResponse(html, dataBuffer, 'html');
    const elapsed = Date.now() - start;

    expect(normalize(result)).toBe(normalize(html));
    expect(elapsed).toBeLessThan(LARGE_TIME_BUDGET_MS);
  }, 60000);
});
