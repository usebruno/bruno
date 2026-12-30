import styled, { css } from 'styled-components';
import { rgba } from 'polished';

const sizeStyles = {
  sm: css`
    gap: 6px;
    padding: 6px 10px;
    font-size: ${(props) => props.theme.font.size.xs};
  `,
  md: css`
    gap: 8px;
    padding: 10px 12px;
    font-size: ${(props) => props.theme.font.size.sm};
  `
};

const getStatusStyles = ({ theme, $status }) => {
  const status = theme.status[$status];

  if (!status) {
    return css`
      background: ${theme.background.surface0};
      border-color: ${theme.border.border1};

      .alert-icon {
        color: ${theme.colors.text.muted};
      }
    `;
  }

  return css`
    background: ${status.background};
    border-color: ${rgba(status.border, 0.3)};

    .alert-icon,
    .alert-title {
      color: ${status.text};
    }
  `;
};

const StyledWrapper = styled.div`
  display: flex;
  align-items: flex-start;
  border: 1px solid transparent;
  border-radius: ${(props) => props.theme.border.radius.base};
  color: ${(props) => props.theme.text};
  line-height: 1.5;

  ${(props) => sizeStyles[props.$size] || sizeStyles.md}
  ${(props) => getStatusStyles(props)}

  /* As tall as one line of text, so the icon stays level with the first line */
  .alert-icon {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    height: 1.5em;
  }

  /* The actions move below the text when they don't fit beside it */
  .alert-body {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    min-width: 0;
  }

  .alert-content {
    flex: 1 1 200px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .alert-title {
    font-weight: 600;
  }

  .alert-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .alert-close {
    flex-shrink: 0;
    /* Taller than a line of text, so pull it in to keep the box height */
    margin: -2px -4px -2px 0;
  }
`;

export default StyledWrapper;
