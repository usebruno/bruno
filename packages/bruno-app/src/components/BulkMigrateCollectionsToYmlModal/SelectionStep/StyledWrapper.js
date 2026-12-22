import styled from 'styled-components';

const StyledWrapper = styled.div`
  .select-all-row {
    background-color: ${(props) => props.theme.background.surface0};
  }

  .row-icon {
    color: ${(props) => props.theme.colors.text.muted};
  }

  .selection-notes {
    font-size: ${(props) => props.theme.font.size.sm};
  }

  .row-label {
    display: flex;
    flex-direction: column;
    min-width: 0;
    cursor: pointer;
  }
`;

export default StyledWrapper;
