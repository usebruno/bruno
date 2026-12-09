import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import DropOverlay from './index';

const renderDropOverlay = () =>
  render(
    <ThemeProvider>
      <DropOverlay />
    </ThemeProvider>
  );

describe('DropOverlay', () => {
  it('announces that a drop opens what is dropped', () => {
    renderDropOverlay();

    expect(screen.getByRole('status')).toHaveTextContent('Drop to open');
  });

  it('explains that folders open in place and files go to Import', () => {
    renderDropOverlay();

    const overlay = screen.getByTestId('open-collection-drop-overlay');
    expect(overlay).toHaveTextContent('Collection folders open in place.');
    expect(overlay).toHaveTextContent('Files (.yml, .zip, Postman, Insomnia, OpenAPI, WSDL) go to Import');
  });
});
