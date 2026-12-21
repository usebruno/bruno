import styled from 'styled-components';

const StyledWrapper = styled.div`
  display: flex;
  align-items: center;

  &:hover {
    background-color: ${(props) => props.theme.workspace.button.bg};
  }
`;

export default StyledWrapper;
