import React, { forwardRef } from 'react';
import { IconX } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

const hasContent = (section) => Boolean(section) || section === 0;

/**
 * A small item the user can click, select or remove. Use StatusBadge for a label they only read.
 */
const Chip = forwardRef(
  (
    {
      children,
      variant = 'outline',
      size = 'md',
      selected,
      disabled = false,
      leftSection = null,
      rightSection = null,
      onClick,
      onRemove,
      removeButtonProps,
      title,
      wrap = false,
      className = '',
      'data-testid': testId,
      ...rest
    },
    ref
  ) => {
    const text = typeof children === 'string' ? children : undefined;
    const isClickable = Boolean(onClick);
    const isRemovable = Boolean(onRemove);
    // Buttons can't be nested, so with both actions the label gets its own button next to the remove one.
    const isSplit = isClickable && isRemovable;
    const buttonProps = { 'type': 'button', onClick, disabled, 'aria-pressed': selected };

    const content = (
      <>
        {hasContent(leftSection) ? <span className="chip-section">{leftSection}</span> : null}
        <span className="chip-label" title={(title ?? text) || undefined}>{children}</span>
        {hasContent(rightSection) ? <span className="chip-section">{rightSection}</span> : null}
      </>
    );

    return (
      <StyledWrapper
        ref={ref}
        {...(isClickable && !isSplit ? { as: 'button', ...buttonProps } : {})}
        $variant={variant}
        $size={size}
        $selected={Boolean(selected)}
        $disabled={disabled}
        $clickable={isClickable}
        $removable={isRemovable}
        $split={isSplit}
        $wrap={wrap}
        className={className}
        data-testid={testId}
        {...rest}
      >
        {isSplit ? <button className="chip-action" {...buttonProps}>{content}</button> : content}
        {isRemovable ? (
          <button
            type="button"
            className="chip-remove"
            onClick={onRemove}
            disabled={disabled}
            aria-label={text ? `Remove ${text}` : 'Remove'}
            data-testid={testId ? `${testId}-remove` : undefined}
            {...removeButtonProps}
          >
            <IconX size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </StyledWrapper>
    );
  }
);

Chip.displayName = 'Chip';

export default Chip;
