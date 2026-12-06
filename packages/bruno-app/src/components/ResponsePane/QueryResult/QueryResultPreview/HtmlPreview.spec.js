import React from 'react';
import { render, screen } from '@testing-library/react';
import HtmlPreview from './HtmlPreview';

describe('HtmlPreview', () => {
  it('uses the webview for small HTML responses', () => {
    const { container } = render(
      <HtmlPreview
        data="<html><body><p>Small response</p></body></html>"
        baseUrl="https://example.com"
        responseSize={100}
      />
    );

    expect(container.querySelector('webview')).not.toBeNull();
  });

  it('uses a source preview instead of a webview for large responses', () => {
    const html = '<html><body><p>Large response source</p></body></html>';
    const { container } = render(
      <HtmlPreview
        data={html}
        baseUrl="https://example.com"
        responseSize={2 * 1024 * 1024}
      />
    );

    expect(container.querySelector('webview')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Live preview is disabled');
    expect(screen.getByTestId('text-preview-container')).toHaveTextContent('Large response source');
  });
});
