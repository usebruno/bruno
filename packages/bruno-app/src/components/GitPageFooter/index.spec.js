import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import GitPageFooter from './index';

const TEST_IDS = { root: 'footer', back: 'footer-back', cancel: 'footer-cancel', confirm: 'footer-confirm' };

const renderFooter = (props = {}) => {
  const handlers = { onCancel: jest.fn(), onConfirm: jest.fn() };
  render(
    <ThemeProvider theme={themes.light}>
      <GitPageFooter confirmText="Clone" onCancel={handlers.onCancel} onConfirm={handlers.onConfirm} testIds={TEST_IDS} {...props} />
    </ThemeProvider>
  );
  return handlers;
};

describe('GitPageFooter', () => {
  it('draws a line above the footer and reaches past the page side padding', () => {
    renderFooter();

    const style = getComputedStyle(screen.getByTestId('footer'));
    expect(style.borderTopWidth).toBe('1px');
    expect(style.borderTopStyle).toBe('solid');
    expect(style.borderTopColor).toBe(themes.light.border.border1);
    expect(style.marginLeft).toBe('-1.25rem');
    expect(style.marginRight).toBe('-1.25rem');
    expect(style.paddingTop).toBe('0.75rem');
    expect(style.paddingBottom).toBe('0.75rem');
    expect(style.paddingLeft).toBe('1.25rem');
    expect(style.paddingRight).toBe('1.25rem');
  });

  it('shows Back with an arrow on the left', () => {
    renderFooter({ onBack: jest.fn() });

    const back = screen.getByTestId('footer-back');
    expect(back).toHaveTextContent('Back');
    expect(back.querySelector('svg')).not.toBeNull();
    expect(screen.getByTestId('footer').firstChild).toContainElement(back);
    expect(screen.getByTestId('footer').firstChild).not.toContainElement(screen.getByTestId('footer-confirm'));
  });

  it('runs the onBack it is given', () => {
    const onBack = jest.fn();
    renderFooter({ onBack });

    fireEvent.click(screen.getByTestId('footer-back'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows no Back without onBack', () => {
    renderFooter();

    expect(screen.queryByTestId('footer-back')).toBeNull();
  });

  it('shows the left content after Back, on the left side', () => {
    renderFooter({ onBack: jest.fn(), left: <span data-testid="count">0 of 3 selected</span> });

    const leftSide = screen.getByTestId('footer').firstChild;
    expect(leftSide).toContainElement(screen.getByTestId('count'));
    expect(leftSide.firstChild).toBe(screen.getByTestId('footer-back').closest('div'));
  });

  it('shows Cancel and the confirm button on the right and runs their handlers', () => {
    const { onCancel, onConfirm } = renderFooter();

    const rightSide = screen.getByTestId('footer').lastChild;
    expect(rightSide).toContainElement(screen.getByTestId('footer-cancel'));
    expect(rightSide).toContainElement(screen.getByTestId('footer-confirm'));
    expect(screen.getByTestId('footer-confirm')).toHaveTextContent('Clone');

    fireEvent.click(screen.getByTestId('footer-cancel'));
    fireEvent.click(screen.getByTestId('footer-confirm'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('hides Cancel with hideCancel', () => {
    renderFooter({ hideCancel: true });

    expect(screen.queryByTestId('footer-cancel')).toBeNull();
    expect(screen.getByTestId('footer-confirm')).toBeInTheDocument();
  });

  it('disables Back, Cancel and the confirm button on request', () => {
    renderFooter({ onBack: jest.fn(), backDisabled: true, cancelDisabled: true, confirmDisabled: true });

    expect(screen.getByTestId('footer-back')).toBeDisabled();
    expect(screen.getByTestId('footer-cancel')).toBeDisabled();
    expect(screen.getByTestId('footer-confirm')).toBeDisabled();
  });
});
