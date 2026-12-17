import React from 'react';
import escapeRegExp from 'lodash/escapeRegExp';

const highlightSearchMatch = (text, query) => {
  if (typeof text !== 'string') return text;
  const needle = query?.trim();
  if (!needle) return text;

  const parts = text.split(new RegExp(`(${escapeRegExp(needle)})`, 'giu'));
  if (parts.length === 1) return text;

  return parts.map((part, index) => (index % 2 === 1
    ? <span className="search-match" key={index}>{part}</span>
    : part));
};

export default highlightSearchMatch;
