import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import Spinner from './index';

describe('Spinner', () => {
  it('announces its label to screen readers', () => {
    render(<Spinner label="Loading collections" />);
    expect(screen.getByRole('status', { name: 'Loading collections' })).not.toHaveAttribute('aria-hidden');
  });

  it('is hidden from screen readers without a label', () => {
    render(<Spinner data-testid="spinner" />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByTestId('spinner')).toHaveAttribute('aria-hidden', 'true');
  });

  it.each([
    [undefined, '16'],
    ['sm', '14'],
    ['md', '16'],
    ['lg', '20'],
    ['huge', '16']
  ])('renders size %s at %spx', (size, px) => {
    render(<Spinner size={size} data-testid="spinner" />);
    expect(screen.getByTestId('spinner')).toHaveAttribute('width', px);
  });

  it('keeps spinning when the caller adds a class', () => {
    render(<Spinner className="ml-1" data-testid="spinner" />);
    expect(screen.getByTestId('spinner')).toHaveClass('animate-spin', 'ml-1');
  });
});
