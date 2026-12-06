import React from 'react';
import { render, screen } from '@testing-library/react';
import TextPreview from './TextPreview';

describe('TextPreview', () => {
  it('limits displayed content when maxCharacters is provided', () => {
    const input = '0123456789ABCDEFGHIJ';

    render(<TextPreview data={input} maxCharacters={12} />);

    expect(screen.getByTestId('text-preview-container')).toHaveTextContent('0123456789AB');
    expect(screen.getByTestId('text-preview-container')).not.toHaveTextContent('CDE');
    expect(screen.getByRole('status')).toHaveTextContent('first 12 characters');
  });

  it('displays the full content when maxCharacters is omitted', () => {
    const input = '0123456789ABCDEFGHIJ';

    render(<TextPreview data={input} />);

    expect(screen.getByTestId('text-preview-container')).toHaveTextContent(input);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
