import styled from 'styled-components';

const StyledWrapper = styled.div`
  .browse-placeholder {
    color: ${(props) => props.theme.colors.text.muted};
    cursor: pointer;

    &:hover:not(:disabled) {
      color: ${(props) => props.theme.text};
      border-color: ${(props) => props.theme.input.focusBorder};
    }

    &:disabled {
      cursor: progress;
    }
  }
`;

export default StyledWrapper;
