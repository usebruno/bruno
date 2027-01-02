import styled, { css } from 'styled-components';

const sizeStyles = {
  sm: css`
    padding: 16px 12px;
    font-size: ${(props) => props.theme.font.size.sm};

    .empty-state-title {
      font-size: ${(props) => props.theme.font.size.base};
    }

    .empty-state-icon svg {
      width: 20px;
      height: 20px;
    }
  `,
  md: css`
    padding: 40px 20px;
    font-size: ${(props) => props.theme.font.size.base};

    .empty-state-title {
      font-size: ${(props) => props.theme.font.size.md};
    }

    .empty-state-icon svg {
      width: 32px;
      height: 32px;
    }
  `
};

const StyledWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  text-align: center;
  line-height: 1.5;
  color: ${(props) => props.theme.colors.text.muted};

  .empty-state-icon {
    display: inline-flex;
    margin-bottom: 4px;
  }

  .empty-state-title {
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }

  .empty-state-title,
  .empty-state-description {
    max-width: min(360px, 100%);
    overflow-wrap: anywhere;
  }

  .empty-state-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 8px;
  }

  ${(props) => sizeStyles[props.$size] || sizeStyles.md}
`;

export default StyledWrapper;
