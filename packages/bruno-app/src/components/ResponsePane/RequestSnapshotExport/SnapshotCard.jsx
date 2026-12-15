import React, { useMemo } from 'react';
import { tokenizeJson } from './snapshot';

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';

const METHOD_COLORS = {
  GET: '#4ec9a7',
  POST: '#e5b567',
  PUT: '#6cb2f5',
  PATCH: '#b48ce0',
  DELETE: '#f07a7a',
  HEAD: '#9aa4b2',
  OPTIONS: '#9aa4b2'
};

const TOKEN_COLORS = {
  plain: '#d6deeb',
  key: '#7dcfff',
  string: '#e5b567',
  number: '#b5cea8',
  boolean: '#ff9e64',
  null: '#9aa4b2'
};

const getStatusColor = (status) => {
  if (typeof status !== 'number') return '#f07a7a';
  if (status >= 200 && status < 300) return '#4ec9a7';
  if (status >= 300 && status < 400) return '#e5c07b';
  return '#f07a7a';
};

const HighlightedJson = ({ text }) => {
  const tokens = useMemo(() => tokenizeJson(text), [text]);
  return (
    <>
      {tokens.map((token, index) => (
        <span key={index} style={{ color: TOKEN_COLORS[token.type] || TOKEN_COLORS.plain }}>{token.text}</span>
      ))}
    </>
  );
};

const BodySection = ({ title, body }) => {
  if (!body) return null;

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{
        fontFamily: MONO_FONT,
        fontSize: 12,
        fontWeight: 700,
        letterSpacing: 1.5,
        color: '#8b949e',
        marginBottom: 10,
        textTransform: 'uppercase'
      }}
      >
        {title}
      </div>
      <pre style={{
        margin: 0,
        fontFamily: MONO_FONT,
        fontSize: 15,
        lineHeight: 1.55,
        color: '#d6deeb',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-all',
        ...(body.placeholder ? { color: '#8b949e', fontStyle: 'italic' } : {})
      }}
      >
        {body.isJson ? <HighlightedJson text={body.text} /> : body.text}
      </pre>
      {body.truncated ? (
        <div style={{
          marginTop: 8,
          fontFamily: MONO_FONT,
          fontSize: 13,
          color: '#8b949e',
          fontStyle: 'italic'
        }}
        >
          {`… truncated, ${body.remainingChars.toLocaleString()} more chars`}
        </div>
      ) : null}
    </div>
  );
};

const SnapshotCard = ({ snapshot }) => {
  const statusParts = [];
  if (snapshot.status !== null) {
    statusParts.push(`${snapshot.status}${snapshot.statusText ? ` ${snapshot.statusText}` : ''}`);
  } else {
    statusParts.push('No response');
  }
  if (snapshot.durationLabel) statusParts.push(snapshot.durationLabel);
  if (snapshot.sizeLabel) statusParts.push(snapshot.sizeLabel);

  return (
    <div
      data-testid="request-snapshot-card"
      style={{
        width: 1080,
        boxSizing: 'border-box',
        padding: 36,
        backgroundColor: '#0d1117',
        borderRadius: 12,
        fontFamily: MONO_FONT
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <span style={{
          color: METHOD_COLORS[snapshot.method] || '#d6deeb',
          fontSize: 18,
          fontWeight: 700,
          lineHeight: 1.4
        }}
        >
          {snapshot.method}
        </span>
        <span style={{
          flex: '1 1 700px',
          color: '#d6deeb',
          fontSize: 17,
          lineHeight: 1.4,
          wordBreak: 'break-all'
        }}
        >
          {snapshot.url}
        </span>
      </div>
      <div style={{
        marginTop: 14,
        fontSize: 15,
        fontWeight: 700,
        color: getStatusColor(snapshot.status)
      }}
      >
        {statusParts.join('  ·  ')}
      </div>
      <BodySection title="Request Body" body={snapshot.requestBody} />
      <BodySection title="Response Body" body={snapshot.responseBody} />
    </div>
  );
};

export default SnapshotCard;
