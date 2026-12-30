import styled from 'styled-components';

const StyledWrapper = styled.div`
  .tags-container {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 40px;
    padding: 8px 0;
  }

  .inherited-tags {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .inherited-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    align-self: flex-start;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 500;
    color: ${(props) => props.theme.text};

    &:hover {
      opacity: 0.8;
    }

    &:focus-visible {
      outline: 2px solid ${(props) => props.theme.text};
      outline-offset: 2px;
      border-radius: 3px;
    }
  }

  /* Tags cascaded down from a parent folder: not removable here, so they read as muted.
     Same size as a Chip. */
  .tag-item.inherited {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    height: 26px;
    max-width: 200px;
    padding: 0 8px;
    gap: 6px;
    border: 1px dashed ${(props) => props.theme.border.border2};
    border-radius: ${(props) => props.theme.border.radius.sm};
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 500;
    color: ${(props) => props.theme.colors.text.subtext2};
    cursor: default;
  }

  .tag-icon {
    color: ${(props) => props.theme.colors.text.subtext2};
    opacity: 0.7;
    flex-shrink: 0;
  }

  .tag-text {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .empty-state {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 24px 16px;
    background-color: ${(props) => props.theme.sidebar.bg};
    border: 2px dashed ${(props) => props.theme.requestTabs.bottomBorder};
    border-radius: 3px;
    color: ${(props) => props.theme.colors.text.muted};
    text-align: left;
  }

  .empty-icon {
    opacity: 0.5;
    flex-shrink: 0;
  }

  .empty-text {
    flex: 1;
    min-width: 0;
  }

  .empty-title {
    font-weight: 500;
    margin: 0 0 4px 0;
    font-size: ${(props) => props.theme.font.size.base};
    color: ${(props) => props.theme.text};
  }

  .empty-subtitle {
    margin: 0;
    font-size: ${(props) => props.theme.font.size.sm};
    opacity: 0.8;
    line-height: 1.5;
    color: ${(props) => props.theme.colors.text.muted};
  }

  /* Responsive design */
  @media (max-width: 480px) {
    .tags-container {
      gap: 6px;
    }
    
    .empty-state {
      padding: 16px 12px;
      flex-direction: column;
      text-align: center;
    }
  }
`;

export default StyledWrapper;
