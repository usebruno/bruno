import styled from 'styled-components';

const StyledWrapper = styled.div`
  display: flex;
  align-items: center;
  margin-right: 4px;

  /* Wider than a normal Chip, to fit the label and the environment name */
  .inherits-from-chip {
    max-width: 280px;
  }

  .inherits-from-icon {
    color: ${(props) => props.theme.colors.text.yellow};
  }

  .inherits-from-label {
    color: ${(props) => props.theme.colors.text.muted};
    font-weight: 400;
  }
`;

export default StyledWrapper;
