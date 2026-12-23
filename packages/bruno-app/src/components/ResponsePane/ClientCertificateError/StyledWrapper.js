import styled from 'styled-components';

const StyledWrapper = styled.div`
  max-width: 720px;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;

  .client-certificate-error-card {
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
    padding: 0.75rem;
    border-radius: ${(props) => props.theme.border.radius.base};
    border: 1px solid ${(props) => props.theme.status.warning.border};
    background: ${(props) => props.theme.status.warning.background};
    color: ${(props) => props.theme.status.warning.text};
  }

  .client-certificate-error-icon {
    flex: none;
    margin-top: 0.125rem;
  }

  .client-certificate-error-content {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    line-height: 1.5;
  }

  .client-certificate-error-title {
    font-weight: 500;
    font-size: ${(props) => props.theme.font.size.sm};
  }

  .client-certificate-error-message {
    font-size: ${(props) => props.theme.font.size.sm};
  }

  .client-certificate-error-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .client-certificate-error-details {
    margin: 0;
    font-family: monospace;
    font-size: ${(props) => props.theme.font.size.xs};
    line-height: 1.4;
    color: ${(props) => props.theme.colors.text.muted};
    white-space: pre-line;
    word-break: break-word;
  }
`;

export default StyledWrapper;
