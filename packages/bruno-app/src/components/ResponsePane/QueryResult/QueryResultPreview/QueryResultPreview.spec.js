import React from 'react';
import { render, screen } from '@testing-library/react';
import QueryResultPreview from './index';
import { MAX_INLINE_RESPONSE_SIZE_BYTES } from '../responseLimits';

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

jest.mock('components/CodeEditor/index', () => () => null);
jest.mock('./XmlPreview/index', () => () => null);
jest.mock('./TextPreview', () => () => null);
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

const renderLargeBinaryPreview = (previewMode, contentType) => render(
  <QueryResultPreview
    selectedTab="preview"
    data=""
    dataBuffer="AAAA"
    formattedData=""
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
});
