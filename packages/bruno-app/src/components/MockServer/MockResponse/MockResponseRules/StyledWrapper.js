import styled from 'styled-components';

const StyledWrapper = styled.div`
  .rules-empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    max-width: 380px;
    margin: 0 auto;
    padding: 2rem 1rem;
    text-align: center;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .rules-empty-title {
    font-size: 13px;
    font-weight: 500;
    color: ${(props) => props.theme.text};
  }

  .rules-empty-hint {
    font-size: 12px;
    line-height: 1.4;
  }

  .path-param-select {
    min-width: 0;
    padding-right: 1.25rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rule-operator {
    line-height: 1.42857143;
    padding: 0.25rem 0.45rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    color: ${(props) => props.theme.input.color || 'inherit'};
    outline: none;

    &:focus {
      border-color: ${(props) => props.theme.input.focusBorder};
    }

    &:disabled {
      opacity: 0.8;
    }
  }
`;

export default StyledWrapper;
