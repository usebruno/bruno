import styled from 'styled-components';

const StyledWrapper = styled.div`
  .tags-container {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 40px;
    padding: 8px 0;
  }

  .tag-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 7px;
    background-color: ${(props) => props.theme.sidebar.bg};
    border: 1px solid ${(props) => props.theme.requestTabs.bottomBorder};
    border-radius: 3px;
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 500;
    color: ${(props) => props.theme.text};
    max-width: 200px;
    transition: all 0.2s ease;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
    cursor: default;

    &:has(.tag-remove:hover) {
      background-color: ${(props) => props.theme.background.surface2};
      border-color: ${(props) => props.theme.requestTabs.bottomBorder};
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
      transform: translateY(-1px);
    }

    .tag-remove {
      cursor: pointer;
    }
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

  /* Tags cascaded down from a parent folder: not removable here, so they read as muted */
  .tag-item.inherited {
    border-style: dashed;
    background-color: transparent;
    box-shadow: none;
    color: ${(props) => props.theme.colors.text.subtext2};
    cursor: pointer;

    &:hover {
      background-color: ${(props) => props.theme.background.surface2};
      color: ${(props) => props.theme.text};
    }

    &:focus-visible {
      outline: 2px solid ${(props) => props.theme.text};
      outline-offset: 2px;
    }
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

  .tag-remove {
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    cursor: pointer;
    padding: 2px;
    border-radius: 3px;
    color: ${(props) => props.theme.colors.text.muted};
    transition: all 0.2s ease;
    flex-shrink: 0;
    opacity: 0.7;

    &:hover {
      color: ${(props) => props.theme.text};
      opacity: 1;
    }

    &:focus-visible {
      outline: 2px solid ${(props) => props.theme.text};
      outline-offset: 1px;
    }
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
    
    .tag-item {
      padding: 4px 8px;
      font-size: ${(props) => props.theme.font.size.xs};
    }
    
    .empty-state {
      padding: 16px 12px;
      flex-direction: column;
      text-align: center;
    }
  }
`;

export default StyledWrapper;
