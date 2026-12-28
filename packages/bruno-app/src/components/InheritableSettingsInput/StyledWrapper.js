import styled from 'styled-components';

const StyledWrapper = styled.div`
  .form-field.form-field--inline {
    align-items: start;

    .form-field-text {
      min-height: 34px;
      justify-content: center;
    }
  }

  .inheritable-control {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }

  .settings-text-input {
    border-radius: ${(props) => props.theme.border.radius.sm};
    border: 1px solid ${(props) => props.theme.input.border};
    background-color: ${(props) => props.theme.input.bg};
    color: ${(props) => props.theme.text};
    outline: none;
    transition: border-color ease-in-out 0.1s;

    &:focus,
    &:focus-visible {
      border-color: ${(props) => props.theme.input.focusBorder};
    }
  }

  .inheritable-input {
    &:disabled {
      cursor: not-allowed;
      opacity: 0.7;
    }

    &::placeholder {
      color: ${(props) => props.theme.colors.text.subtext2};
      opacity: 1;
    }
  }

  .inheritable-status {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 6px;
    white-space: nowrap;
    font-size: ${(props) => props.theme.font.size.sm};
    line-height: 16px;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .inheritable-info {
    display: inline-flex;
    align-items: center;
  }

  .inheritable-info-button {
    display: inline-flex;
    align-items: center;
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    cursor: default;

    &:focus-visible {
      outline: 2px solid ${(props) => props.theme.textLink};
      outline-offset: 2px;
      border-radius: 2px;
    }
  }

  .inheritable-source {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid ${(props) => props.theme.textLink};
      outline-offset: 2px;
      border-radius: 2px;
    }
  }

  .inheritable-link {
    padding: 0;
    border: none;
    background: none;
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.textLink};
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid ${(props) => props.theme.textLink};
      outline-offset: 2px;
      border-radius: 2px;
    }
  }
`;

export default StyledWrapper;
