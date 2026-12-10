import styled from 'styled-components';

const StyledWrapper = styled.div`
  &.diff-section .diff-section-content {
    font-size: ${(props) => props.theme.font.size.xs};
  }
`;

export default StyledWrapper;
