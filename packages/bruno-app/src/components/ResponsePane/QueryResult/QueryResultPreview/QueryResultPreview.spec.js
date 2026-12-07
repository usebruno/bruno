import React from 'react';
import { render, screen } from '@testing-library/react';
import QueryResultPreview from './index';
import { MAX_INLINE_RESPONSE_SIZE_BYTES, MAX_RESPONSE_PREVIEW_CHARACTERS } from '../responseLimits';

jest.mock('react-redux', () => ({
  useSelector: (selector) => selector({
    app: {
      preferences: {
        font: { codeFont: 'default', codeFontSize: 13 }
      }
    }
  }),
  useDispatch: () => jest.fn()
}));

jest.mock('hooks/usePersistedState', () => ({
  usePersistedState: () => [0, jest.fn()]
}));

jest.mock('utils/codemirror/linkClickHandler', () => ({
  resolveLinkClickHandler: () => jest.fn()
}));

jest.mock('components/CodeEditor/index', () => ({ value }) =>
  require('react').createElement('div', { 'data-testid': 'code-editor' }, value)
);
jest.mock('./XmlPreview/index', () => () => null);
jest.mock('./TextPreview', () => ({ data, forceTruncated }) => {
  const React = require('react');

  return React.createElement(
    React.Fragment,
    null,
    React.createElement('div', { 'data-testid': 'text-preview' }, String(data ?? '')),
    forceTruncated && React.createElement('div', { role: 'status' }, 'Preview limited')
  );
});
jest.mock('./HtmlPreview', () => () => null);
jest.mock('./VideoPreview', () => () =>
  require('react').createElement('div', { 'data-testid': 'video-preview' })
);
jest.mock('./JsonPreview', () => () => null);

jest.mock('react-pdf', () => {
  const React = require('react');
  return {
    Document: ({ children }) => React.createElement('div', { 'data-testid': 'pdf-preview' }, children),
    Page: () => React.createElement('div', { 'data-testid': 'pdf-page' })
  };
});

jest.mock('pdfjs-dist/build/pdf.worker', () => ({}));

jest.mock('pdfjs-dist/build/pdf', () => ({
  GlobalWorkerOptions: {}
}));

const renderLargeBinaryPreview = (previewMode, contentType, overrides = {}) => render(
  <QueryResultPreview
    selectedTab={overrides.selectedTab || 'preview'}
    data={overrides.data ?? ''}
    dataBuffer={overrides.dataBuffer || 'AAAA'}
    formattedData=""
    selectedFormat={overrides.selectedFormat || 'base64'}
    item={{ uid: 'item-1', requestSent: { url: 'https://example.com' } }}
    contentType={contentType}
    collection={{ uid: 'collection-1' }}
    codeMirrorMode="text/plain"
    previewMode={previewMode}
    disableRunEventListener={false}
    displayedTheme="light"
    docKey="response:preview"
    responseSize={MAX_INLINE_RESPONSE_SIZE_BYTES + 1}
  />
);
describe('QueryResultPreview large binary responses', () => {
  it('preserves image previews', () => {
    const { container } = renderLargeBinaryPreview('preview-image', 'image/png');

    expect(container.querySelector('img')).not.toBeNull();
  });

  it('preserves PDF previews', () => {
    renderLargeBinaryPreview('preview-pdf', 'application/pdf');

    expect(screen.getByTestId('pdf-preview')).toBeInTheDocument();
  });

  it('preserves audio previews', () => {
    const { container } = renderLargeBinaryPreview('preview-audio', 'audio/mpeg');

    expect(container.querySelector('audio')).not.toBeNull();
  });

  it('preserves video previews', () => {
    renderLargeBinaryPreview('preview-video', 'video/mp4');

    expect(screen.getByTestId('video-preview')).toBeInTheDocument();
  });
  it('preserves the original numeric value in a large Raw preview', () => {
    const originalRawData = '{"id":9007199254740993}';

    renderLargeBinaryPreview('preview-text', 'application/json', {
      selectedFormat: 'raw',
      data: { id: 9007199254740992 },
      dataBuffer: Buffer.from(originalRawData).toString('base64')
    });

    expect(screen.getByTestId('text-preview')).toHaveTextContent(originalRawData);
  });

  it('provides bounded Base64 data in the Editor for large binary responses', () => {
    const dataBuffer = Buffer.alloc(MAX_INLINE_RESPONSE_SIZE_BYTES + 100, 65).toString('base64');

    renderLargeBinaryPreview('preview-image', 'image/png', {
      selectedTab: 'editor',
      selectedFormat: 'base64',
      dataBuffer
    });

    const editor = screen.getByTestId('code-editor');

    expect(editor.textContent.length).toBeGreaterThan(0);
    expect(editor.textContent.length).toBeLessThanOrEqual(100 * 1024);
    expect(screen.getByRole('status')).toHaveTextContent('limited');
  });

  it('provides bounded hex data in the Editor for large binary responses', () => {
    const dataBuffer = Buffer.alloc(MAX_INLINE_RESPONSE_SIZE_BYTES + 100, 65).toString('base64');

    renderLargeBinaryPreview('preview-image', 'image/png', {
      selectedTab: 'editor',
      selectedFormat: 'hex',
      dataBuffer
    });

    const editor = screen.getByTestId('code-editor');

    expect(editor.textContent).toContain('00000000:');
    expect(editor.textContent.length).toBeGreaterThan(0);
    expect(editor.textContent.length).toBeLessThanOrEqual(100 * 1024);
    expect(screen.getByRole('status')).toHaveTextContent('limited');
  });
  it('keeps large non-binary responses bounded in the Editor tab', () => {
    renderLargeBinaryPreview('preview-text', 'text/plain', {
      selectedTab: 'editor',
      data: 'Large response preview'
    });

    expect(screen.getByTestId('text-preview')).toHaveTextContent('Large response preview');
    expect(screen.queryByTestId('code-editor')).not.toBeInTheDocument();
  });

  it('does not include a replacement character when Raw preview ends inside a UTF-8 sequence', () => {
    const originalRawData = `${'a'.repeat(MAX_RESPONSE_PREVIEW_CHARACTERS - 1)}\u{1F600}tail`;

    renderLargeBinaryPreview('preview-text', 'application/json', {
      selectedFormat: 'raw',
      dataBuffer: Buffer.from(originalRawData).toString('base64')
    });

    const previewText = screen.getByTestId('text-preview').textContent;

    expect(previewText).toBe('a'.repeat(MAX_RESPONSE_PREVIEW_CHARACTERS - 1));
    expect(previewText).not.toContain('\uFFFD');
  });

  it('does not include a replacement character when Raw preview ends inside a 2-byte UTF-8 sequence', () => {
    const originalRawData = `${'a'.repeat(MAX_RESPONSE_PREVIEW_CHARACTERS - 1)}\u00e9tail`;

    renderLargeBinaryPreview('preview-text', 'application/json', {
      selectedFormat: 'raw',
      dataBuffer: Buffer.from(originalRawData).toString('base64')
    });

    const previewText = screen.getByTestId('text-preview').textContent;

    expect(previewText).toBe('a'.repeat(MAX_RESPONSE_PREVIEW_CHARACTERS - 1));
    expect(previewText).not.toContain('\uFFFD');
  });

  it('does not include a replacement character when Raw preview ends inside a 3-byte UTF-8 sequence', () => {
    const originalRawData = `${'a'.repeat(MAX_RESPONSE_PREVIEW_CHARACTERS - 1)}\u20ac tail`;

    renderLargeBinaryPreview('preview-text', 'application/json', {
      selectedFormat: 'raw',
      dataBuffer: Buffer.from(originalRawData).toString('base64')
    });

    const previewText = screen.getByTestId('text-preview').textContent;

    expect(previewText).toBe('a'.repeat(MAX_RESPONSE_PREVIEW_CHARACTERS - 1));
    expect(previewText).not.toContain('\uFFFD');
  });
  it('shows the truncation notice for a large Raw preview', () => {
    const originalRawData = `${'a'.repeat(MAX_RESPONSE_PREVIEW_CHARACTERS - 1)}\u{1F600}tail`;

    renderLargeBinaryPreview('preview-text', 'application/json', {
      selectedFormat: 'raw',
      data: { id: 9007199254740992 },
      dataBuffer: Buffer.from(originalRawData).toString('base64')
    });

    expect(screen.getByText('Preview limited')).toBeInTheDocument();
  });
});
