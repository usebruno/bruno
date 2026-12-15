import React from 'react';
import { render as renderInDom } from '@testing-library/react';
import highlightSearchMatch from './highlightSearchMatch';

const render = (text, query) => renderInDom(<div>{highlightSearchMatch(text, query)}</div>).container.firstChild.innerHTML;

describe('highlightSearchMatch', () => {
  it('wraps a match in the search-match span', () => {
    expect(render('Get users', 'users')).toBe('Get <span class="search-match">users</span>');
  });

  it('matches case-insensitively and keeps the original casing', () => {
    expect(render('Get Users', 'users')).toBe('Get <span class="search-match">Users</span>');
  });

  it('highlights every occurrence', () => {
    expect(render('abab', 'ab')).toBe('<span class="search-match">ab</span><span class="search-match">ab</span>');
  });

  it('ignores surrounding whitespace in the query', () => {
    expect(render('Get users', '  users ')).toBe('Get <span class="search-match">users</span>');
  });

  it('returns the text unchanged when nothing matches or the query is empty', () => {
    expect(highlightSearchMatch('Get users', 'orders')).toBe('Get users');
    expect(highlightSearchMatch('Get users', '   ')).toBe('Get users');
    expect(highlightSearchMatch('Get users', undefined)).toBe('Get users');
  });

  it('returns a non-string value as is', () => {
    expect(highlightSearchMatch(undefined, 'a')).toBeUndefined();
    expect(highlightSearchMatch(42, '4')).toBe(42);
  });

  it('keeps original-text offsets when lowercasing changes character length', () => {
    // "İ".toLowerCase() is "i̇" (2 code units), which used to shift the highlight onto "PI"
    expect(render('İstanbul API', 'api')).toBe('İstanbul <span class="search-match">API</span>');
  });
});
