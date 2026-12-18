import styled from 'styled-components';

const StyledWrapper = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem 0.75rem;
  min-width: 0;
  margin-bottom: 0.5rem;
  font-size: ${(props) => props.theme.font.size.xs};
  color: ${(props) => props.theme.colors.text.muted};

  .env-context-prefix {
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .env-context-item {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-width: 0;
    max-width: 100%;
    padding: 0.125rem 0.375rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.background.surface0};
    border: 1px solid ${(props) => props.theme.border.subtle};
  }

  .env-context-icon {
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .env-context-label {
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .env-context-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: ${(props) => props.theme.text};
    font-weight: 500;
  }
`;

export default StyledWrapper;
