import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import StatusDot from './index';

describe('StatusDot', () => {
  it('renders the default dot without the error color', () => {
    render(<StatusDot />);
    expect(screen.getByTestId('status-dot')).not.toHaveClass('text-red-500');
  });

  it('uses the error color for the error type', () => {
    render(<StatusDot type="error" />);
    expect(screen.getByTestId('status-dot')).toHaveClass('text-red-500');
  });

  it('suffixes the test id with dataTestId', () => {
    render(<StatusDot dataTestId="auth" />);
    expect(screen.getByTestId('status-dot-auth')).toBeInTheDocument();
  });
});
