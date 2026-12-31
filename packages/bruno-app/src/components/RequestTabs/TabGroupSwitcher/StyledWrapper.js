import styled from 'styled-components';

const StyledWrapper = styled.div`
  margin-left: auto;
  padding-right: 0.5rem;
  flex-shrink: 0;

  .tab-group-badge {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    max-width: 11.25rem;
    padding: 0.125rem 0.5rem;
    border-radius: ${(props) => props.theme.border.radius.base};
    border: 0.0625rem solid ${(props) => props.theme.border.border1};
    background: transparent;
    color: ${(props) => props.theme.text};
    font-size: ${(props) => props.theme.font.size.sm};
    white-space: nowrap;
    cursor: pointer;

    &:hover {
      background: ${(props) => props.theme.dropdown.hoverBg};
    }

    &.icon-only {
      justify-content: center;
      width: 1.75rem;
      height: 1.75rem;
      padding: 0;
      border-color: transparent;
      color: ${(props) => props.theme.colors.text.muted};

      &:hover {
        color: ${(props) => props.theme.text};
      }
    }
  }

  .tab-group-badge-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @keyframes tab-group-badge-flash {
    0%, 60% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }

  .tab-group-badge-flash {
    position: absolute;
    inset: -0.0625rem;
    border: 0.0625rem solid ${(props) => props.theme.dropdown.selectedColor};
    border-radius: inherit;
    pointer-events: none;
    opacity: 0;
    animation: tab-group-badge-flash 1.2s ease-out;
  }
`;

export default StyledWrapper;
