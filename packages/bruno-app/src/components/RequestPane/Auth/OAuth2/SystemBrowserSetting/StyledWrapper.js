import styled from 'styled-components';

const StyledWrapper = styled.div`
  .read-only-setting input[type='checkbox'],
  .read-only-setting label {
    cursor: not-allowed;
  }

  .separator {
    color: ${(props) => props.theme.colors.text.muted};
  }

  .edit-in-preferences {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.primary.text};

    &:hover {
      text-decoration: underline;
    }
  }
`;

export default StyledWrapper;
