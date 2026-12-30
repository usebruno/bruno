import styled, { css } from 'styled-components';

const sizeStyles = {
  sm: css`
    height: 22px;
    padding: 0 6px;
    gap: 4px;
    font-size: ${(props) => props.theme.font.size.xs};
  `,
  md: css`
    height: 26px;
    padding: 0 8px;
    gap: 6px;
    font-size: ${(props) => props.theme.font.size.sm};
  `
};

const variantStyles = {
  outline: css`
    border-color: ${(props) => props.theme.border.border2};
    color: ${(props) => props.theme.text};
  `,
  ghost: css`
    border-color: transparent;
    color: ${(props) => props.theme.colors.text.muted};
  `
};

const focusRing = css`
  outline: 2px solid ${(props) => props.theme.input.focusBorder};
  outline-offset: 1px;
`;

const StyledWrapper = styled.span`
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  min-width: 0;
  max-width: min(200px, 100%);
  border: 1px solid transparent;
  border-radius: ${(props) => props.theme.border.radius.sm};
  background: transparent;
  font-family: inherit;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;

  ${(props) => sizeStyles[props.$size] || sizeStyles.md}
  ${(props) => variantStyles[props.$variant] || variantStyles.outline}

  ${(props) => props.$removable && css`
    padding-right: 3px;
  `}

  ${(props) => props.$split && css`
    padding-left: 0;

    .chip-action {
      display: inline-flex;
      align-items: center;
      align-self: stretch;
      flex: 1 1 auto;
      min-width: 0;
      gap: inherit;
      padding: 0 0 0 ${props.$size === 'sm' ? '6px' : '8px'};
      border: none;
      border-radius: inherit;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: inherit;

      &:focus-visible {
        ${focusRing}
      }
    }
  `}

  ${(props) => props.$clickable && !props.$disabled && css`
    cursor: pointer;

    &:hover {
      background: ${props.theme.background.surface0};
      color: ${props.theme.text};
    }
  `}

  ${(props) => props.$selected && css`
    &,
    &:hover {
      background: ${props.theme.background.surface1};
      color: ${props.theme.text};
    }
  `}

  ${(props) => props.$disabled && css`
    opacity: 0.5;
    cursor: not-allowed;
  `}

  &:focus-visible {
    ${focusRing}
  }

  .chip-section {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .chip-label {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    /* line-height 1 would cut off letters like g and y */
    line-height: 1.4;
  }

  ${(props) => props.$wrap && css`
    height: auto;
    min-height: ${props.$size === 'sm' ? '22px' : '26px'};
    max-width: 100%;
    padding-top: 2px;
    padding-bottom: 2px;

    .chip-label {
      white-space: normal;
      overflow-wrap: anywhere;
    }
  `}

  .chip-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: ${(props) => props.theme.colors.text.muted};
    cursor: pointer;

    &:hover:not(:disabled) {
      background: ${(props) => props.theme.background.surface2};
      color: ${(props) => props.theme.text};
    }

    &:focus-visible {
      ${focusRing}
      outline-offset: 0;
    }

    &:disabled {
      cursor: not-allowed;
    }
  }
`;

export default StyledWrapper;
