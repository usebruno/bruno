import styled from 'styled-components';

const StyledWrapper = styled.div`
  position: relative;
  width: 100%;
  height: 100%;

  .tab-label {
    overflow: hidden;
    align-items: center;
    position: relative;
    flex: 1;
    min-width: 0;
  }

  .tab-method {
    font-size: 0.6875rem;
    letter-spacing: 0.02em;
    flex-shrink: 0;
  }

  .tab-name {
    position: relative;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 0.8125rem;

    // so that the name does not cutoff when italicized
    padding-right: 2px;
  }

  .tab-name-context {
    margin-left: 0.25rem;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .example-icon {
    color: ${(props) => props.theme.requestTabs.example.iconColor};
  }

  .tab-attention-dot {
    background-color: ${(props) => props.theme.status.warning.text};
  }
`;

export default StyledWrapper;
