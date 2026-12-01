import styled from 'styled-components';

const StyledWrapper = styled.div`
  .ssh-fallback-notice {
    background-color: ${(props) => props.theme.status.warning.background};
    border: 1px solid ${(props) => props.theme.status.warning.border};
    border-radius: ${(props) => props.theme.border.radius.base};
    padding: 0.75rem;
  }

  .ssh-fallback-notice-icon {
    color: ${(props) => props.theme.status.warning.text};
    flex-shrink: 0;
  }

  .ssh-fallback-notice-title {
    font-weight: 600;
    margin-bottom: 0.25rem;
  }

  .ssh-fallback-notice-body {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .ssh-fallback-notice-body code {
    background-color: ${(props) => props.theme.background.mantle};
    border: 1px solid ${(props) => props.theme.border.border0};
    border-radius: ${(props) => props.theme.border.radius.sm};
    font-size: ${(props) => props.theme.font.size.xs};
    padding: 0.15em 0.35em;
  }

  .ssh-fallback-details-toggle {
    background: transparent;
    border: 0;
    padding: 0;
    margin-top: 0.5rem;
    color: ${(props) => props.theme.status.warning.text};
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }

  .ssh-fallback-details {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
    background-color: ${(props) => props.theme.background.mantle};
    border: 1px solid ${(props) => props.theme.border.border0};
    border-radius: ${(props) => props.theme.border.radius.base};
    padding: 0.5rem;
    margin-top: 0.5rem;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 150px;
    overflow-y: auto;
  }

  .ssh-account-field {
    width: 11rem;
    flex-shrink: 0;
  }
`;

export default StyledWrapper;
