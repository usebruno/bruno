import styled from 'styled-components';

const StyledWrapper = styled.div`
  .status-icon {
    color: ${(props) => props.theme.colors.text.muted};
  }

  .status-icon.status-done {
    color: ${(props) => props.theme.status.success.text};
  }

  .status-icon.status-failed {
    color: ${(props) => props.theme.status.danger.text};
  }

  .status-icon.status-migrating {
    color: ${(props) => props.theme.accents.primary};
  }

  .row-meta-failed,
  .row-error {
    color: ${(props) => props.theme.status.danger.text};
  }

  .row-error {
    font-size: ${(props) => props.theme.font.size.sm};
    white-space: pre-wrap;
    word-break: break-word;
  }

  .row-error.row-warning {
    color: ${(props) => props.theme.status.warning.text};
  }

  .row-error-toggle {
    align-self: flex-start;
    font-size: ${(props) => props.theme.font.size.sm};
  }

  .migration-progress-track {
    height: 4px;
    border-radius: 2px;
    background-color: ${(props) => props.theme.background.mantle};
    overflow: hidden;
  }

  .migration-progress-fill {
    height: 100%;
    border-radius: 2px;
    background-color: ${(props) => props.theme.accents.primary};
    transition: width 0.15s ease;
  }
`;

export default StyledWrapper;
