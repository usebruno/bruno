import { createAppendState, renderAppendOnly } from './appendOnly';

const setup = () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return { host, state: createAppendState() };
};
const render = (ctx, text, caret = false) => renderAppendOnly(ctx.host, ctx.state, text, caret);

describe('renderAppendOnly', () => {
  it('formats headings, bold and inline code as it types without showing the markers', () => {
    const ctx = setup();
    render(ctx, '## Title\n\nBody **bold** and `code`.');
    expect(ctx.host.querySelector('h2').textContent).toBe('Title');
    expect(ctx.host.querySelector('strong').textContent).toBe('bold');
    expect(ctx.host.querySelector('code').textContent).toBe('code');
    expect(ctx.host.textContent).not.toMatch(/[#*`]/);
  });

  it('keeps rendered elements as the same nodes and only appends at the end', () => {
    const ctx = setup();
    render(ctx, '## Ti');
    const heading = ctx.host.querySelector('h2');
    render(ctx, '## Title two\n\nSecond paragraph');
    expect(ctx.host.querySelector('h2')).toBe(heading);
    expect(heading.textContent).toBe('Title two');
    expect(ctx.host.querySelectorAll('p')).toHaveLength(1);
  });

  it('feeding characters one by one gives the same result as feeding all at once', () => {
    const text = '## Step one\n\nFirst check the **status code** is 200.\n\n- a\n- b\n\n1. one\n2. two\n\n> quote *italic*';
    const whole = setup();
    render(whole, text);
    const stepwise = setup();
    for (let i = 1; i <= text.length; i++) render(stepwise, text.slice(0, i));
    const normalize = (el) => el.textContent.replace(/\s+/g, '') + '|' + [...el.querySelectorAll('*')].filter((n) => !n.classList.contains('ch') && !n.classList.contains('caret')).map((n) => n.tagName).join(',');
    expect(normalize(stepwise.host)).toBe(normalize(whole.host));
  });

  it('lists, quotes and line breaks', () => {
    const ctx = setup();
    render(ctx, '- a\n- b\n\n1. one\n2. two\n\n> quote\n\nline one\nline two');
    expect(ctx.host.querySelectorAll('ul > li')).toHaveLength(2);
    expect(ctx.host.querySelectorAll('ol > li')).toHaveLength(2);
    expect(ctx.host.querySelector('blockquote p').textContent).toBe('quote');
    expect(ctx.host.querySelectorAll('br')).toHaveLength(1);
  });

  it('does not show unfinished markers', () => {
    const ctx = setup();
    render(ctx, 'Body *');
    expect(ctx.host.textContent).toBe('Body ');
    render(ctx, 'Body **bo');
    expect(ctx.host.querySelector('strong').textContent).toBe('bo');
  });

  it('keeps a lone star literal across a line break', () => {
    const ctx = setup();
    render(ctx, 'a *\nb');
    expect(ctx.host.textContent).toBe('a *b');
    expect(ctx.host.querySelector('em')).toBeNull();
    expect(ctx.host.querySelector('br')).not.toBeNull();
  });

  it('closes italic emphasis before a line break after the closing star', () => {
    const ctx = setup();
    render(ctx, '*italic*\nnext');
    expect(ctx.host.querySelector('em').textContent).toBe('italic');
    expect(ctx.host.querySelector('em br')).toBeNull();
    expect(ctx.host.querySelector('p > br')).not.toBeNull();
    expect(ctx.host.textContent).toBe('italicnext');
  });

  it('does not carry a pending star into the next list item', () => {
    const ctx = setup();
    render(ctx, '- item *\n- next');
    const items = ctx.host.querySelectorAll('ul > li');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toBe('item *');
    expect(items[1].textContent).toBe('next');
    expect(ctx.host.querySelector('li em')).toBeNull();
  });

  it('gives Han characters the hz class, only fades other characters in, and leaves whitespace unwrapped', () => {
    const ctx = setup();
    render(ctx, '好a 1');
    const spans = [...ctx.host.querySelectorAll('span.ch')];
    expect(spans.map((s) => s.textContent)).toEqual(['好', 'a', '1']);
    expect(spans[0].classList.contains('hz')).toBe(true);
    expect(spans[1].classList.contains('hz')).toBe(false);
  });

  it('increases the animation delay within a batch up to a cap', () => {
    const ctx = setup();
    render(ctx, 'abcdefghijklmnop');
    const delays = [...ctx.host.querySelectorAll('span.ch')].map((s) => parseInt(s.style.animationDelay, 10));
    expect(delays[0]).toBe(0);
    expect(delays[1]).toBe(14);
    expect(Math.max(...delays)).toBe(160);
  });

  it('turns spans back into plain text after the animation ends', () => {
    const ctx = setup();
    render(ctx, 'ab');
    ctx.host.querySelector('span.ch').dispatchEvent(new Event('animationend'));
    expect(ctx.host.querySelectorAll('span.ch')).toHaveLength(1);
    expect(ctx.host.textContent).toBe('ab');
  });

  it('starts over only when the text no longer matches', () => {
    const ctx = setup();
    render(ctx, 'old content');
    render(ctx, 'new content');
    expect(ctx.host.textContent).toBe('new content');
  });

  it('does not create spans when many characters are appended at once', () => {
    const ctx = setup();
    render(ctx, 'x'.repeat(200));
    expect(ctx.host.querySelectorAll('span.ch')).toHaveLength(0);
    expect(ctx.host.textContent).toHaveLength(200);
  });

  it('puts the caret at the end of the last block and removes it afterwards', () => {
    const ctx = setup();
    render(ctx, 'a\n\nb', true);
    const blocks = ctx.host.querySelectorAll('p');
    expect(blocks[1].lastChild.className).toBe('caret');
    expect(blocks[0].querySelector('.caret')).toBeNull();
    render(ctx, 'a\n\nbc', false);
    expect(ctx.host.querySelector('.caret')).toBeNull();
  });
});
