import styled from 'styled-components';

const StyledWrapper = styled.div`
  max-width: 600px;

  .http-version-error-message {
    white-space: pre-line;
    color: ${(props) => props.theme.colors.text.danger};
  }

  .http-version-error-body {
    line-height: 1.5;
    color: ${(props) => props.theme.colors.text.muted};

    strong {
      font-weight: 500;
      color: ${(props) => props.theme.text};
    }
  }
`;

export default StyledWrapper;
