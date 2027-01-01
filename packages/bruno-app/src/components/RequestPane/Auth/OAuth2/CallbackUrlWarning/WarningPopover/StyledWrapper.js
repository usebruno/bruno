import styled from 'styled-components';

const StyledWrapper = styled.span`
  .warning-trigger {
    color: ${(props) => props.theme.primary.text};
    cursor: pointer;
  }

  .warning-popover {
    padding: 0.5rem 0.75rem;
    white-space: nowrap;
    font-size: ${(props) => props.theme.font.size.sm};
  }

  .warning-title {
    color: ${(props) => props.theme.text};
  }

  .warning-close {
    padding: 0.125rem;
    color: ${(props) => props.theme.colors.text.muted};
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .warning-action {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: ${(props) => props.theme.textLink};
    cursor: pointer;

    &:hover {
      text-decoration: underline;
      text-underline-offset: 2px;
    }
  }
`;

export default StyledWrapper;
