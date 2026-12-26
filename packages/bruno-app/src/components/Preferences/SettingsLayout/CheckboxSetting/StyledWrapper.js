import styled from 'styled-components';

const StyledWrapper = styled.div`
  display: flex;
  flex-direction: column;

  .setting-checkbox-control {
    display: flex;
    align-items: center;
    gap: 0.5rem;

    input[type='checkbox'] {
      margin: 0;
      flex-shrink: 0;
    }
  }

  .setting-checkbox-label {
    font-size: ${(props) => props.theme.font.size.base};
    color: ${(props) => props.theme.text};
    cursor: pointer;
    margin: 0;
  }

  .setting-checkbox-description {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
    margin: 0.125rem 0 0 1.5rem;
  }

  .setting-checkbox-children {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0.3rem 0 0 1.5rem;
  }

  @keyframes setting-focus-flash {
    0%, 60% {
      background-color: ${(props) => props.theme.status.warning.background};
      box-shadow: 0 0 0 4px ${(props) => props.theme.status.warning.background};
    }
    100% {
      background-color: transparent;
      box-shadow: 0 0 0 4px transparent;
    }
  }

  &.setting-focus-flash {
    border-radius: 2px;
    animation: setting-focus-flash 2.5s ease-in-out;
  }

  @media (prefers-reduced-motion: reduce) {
    &.setting-focus-flash {
      animation: none;
      background-color: ${(props) => props.theme.status.warning.background};
      box-shadow: 0 0 0 4px ${(props) => props.theme.status.warning.background};
    }
  }

  &.is-disabled {
    .setting-checkbox-label {
      color: ${(props) => props.theme.colors.text.muted};
      cursor: not-allowed;
    }

    input[type='checkbox'] {
      cursor: not-allowed;
      opacity: 0.5;
    }
  }
`;

export default StyledWrapper;
