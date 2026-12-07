import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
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

  it('does not make a URL clickable when truncation cuts it off', () => {
    const onLinkClick = jest.fn();
    const input = 'https://example.com/users/12345';
    const maxCharacters = input.indexOf('12345') + 2;

    render(
      <TextPreview
        data={input}
        maxCharacters={maxCharacters}
        onLinkClick={onLinkClick}
      />
    );

    expect(screen.queryByTestId('text-preview-link')).toBeNull();
    expect(screen.getByTestId('text-preview-container')).toHaveTextContent('https://example.com/users/12');
  });

  it('keeps complete URLs before the truncation boundary clickable', () => {
    const onLinkClick = jest.fn();
    const completeUrl = 'https://example.com/complete';
    const input = `${completeUrl} https://example.com/users/12345`;
    const maxCharacters = completeUrl.length + 1 + 'https://example.com/users/12'.length;

    render(
      <TextPreview
        data={input}
        maxCharacters={maxCharacters}
        onLinkClick={onLinkClick}
      />
    );

    const link = screen.getByTestId('text-preview-link');
    expect(link).toHaveTextContent(completeUrl);

    fireEvent.click(link);
    expect(onLinkClick).toHaveBeenCalledWith(completeUrl);
  });

  it('shows the truncation notice when the caller confirms more content exists', () => {
    const input = '0123456789AB';

    render(<TextPreview data={input} maxCharacters={12} forceTruncated />);

    expect(screen.getByTestId('text-preview-container')).toHaveTextContent(input);
    expect(screen.getByRole('status')).toHaveTextContent('first 12 characters');
  });
});
