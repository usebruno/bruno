import styled from 'styled-components';
import iconInputStyles from 'components/IconInputStyles';

const StyledWrapper = styled.div`
  ${iconInputStyles}

  input {
    height: 1.875rem;
    padding-left: 1.75rem;
    font-size: ${(props) => props.theme.font.size.sm};
  }
`;

export default StyledWrapper;
