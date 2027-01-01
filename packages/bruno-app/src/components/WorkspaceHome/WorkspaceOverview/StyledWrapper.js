import styled from 'styled-components';

const StyledWrapper = styled.div`
  flex: 1 1 0%;
  min-height: 0;

  .overview-layout {
    display: flex;
    height: 100%;

    &.dragging {
      cursor: col-resize;
      user-select: none;
    }
  }

  .overview-main {
    flex: 3;
    min-width: 0;
    padding: 20px 16px 16px;
    overflow-y: auto;
  }

  .dragbar-wrapper {
    display: flex;
    justify-content: center;
    width: 9px;
    margin: 0 -4px;
    cursor: col-resize;
    flex-shrink: 0;
    z-index: 1;

    .dragbar-handle {
      height: 100%;
      width: 1px;
      background: ${(props) => props.theme.workspace.border};
    }

    &:hover .dragbar-handle {
      background: ${(props) => props.theme.requestTabPanel.dragbar.activeBorder};
    }
  }

  .overview-docs {
    display: flex;
    flex: 2;
    min-width: 0;
    flex-direction: column;
    overflow: hidden;
  }

  .stats-row {
    display: flex;
    gap: 24px;
    margin-bottom: 16px;
  }

  .stat-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .stat-value {
    font-size: 22px;
    font-weight: 600;
    color: ${(props) => props.theme.text};
    line-height: 1;
  }

  .stat-label {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .quick-actions-section {
    margin-bottom: 16px;
  }

  .bru-format-banner {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
    padding: 12px 14px;
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.md};
    background-color: ${(props) => props.theme.background.mantle};
  }

  .bru-format-banner-icon {
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .bru-format-banner-text {
    flex: 1;
    min-width: 0;
  }

  .bru-format-banner-title {
    color: ${(props) => props.theme.text};
    font-weight: 500;
  }

  .bru-format-banner-description {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .section-title {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 500;
    color: ${(props) => props.theme.colors.text.muted};
    margin-bottom: 8px;
  }

  .quick-actions-buttons {
    display: flex;
    gap: 8px;
  }

  .quick-action-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border: 1px solid ${(props) => props.theme.brand};
    border-radius: ${(props) => props.theme.border.radius.base};
    background: transparent;
    color: ${(props) => props.theme.brand};
    font-size: ${(props) => props.theme.font.size.sm};
    cursor: pointer;
    transition: all 0.15s ease;

    &:hover {
      background: ${(props) => props.theme.brand}10;
    }
  }

  .collections-section {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
`;

export default StyledWrapper;
