import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import ColorBadge from './index';

describe('ColorBadge', () => {
  it('fills with the given color at the default size', () => {
    render(<ColorBadge color="#ff0000" />);
    expect(screen.getByTestId('color-badge')).toHaveStyle({ backgroundColor: '#ff0000', width: '10px', height: '10px' });
  });

  it('is transparent without a color', () => {
    render(<ColorBadge />);
    expect(screen.getByTestId('color-badge').style.backgroundColor).toBe('transparent');
  });

  it('accepts a numeric or a CSS string size', () => {
    const { rerender } = render(<ColorBadge size={16} />);
    expect(screen.getByTestId('color-badge')).toHaveStyle({ width: '16px', height: '16px' });

    rerender(<ColorBadge size="2rem" />);
    expect(screen.getByTestId('color-badge')).toHaveStyle({ width: '2rem', height: '2rem' });
  });
});
