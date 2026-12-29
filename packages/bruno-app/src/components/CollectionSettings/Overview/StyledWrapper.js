import styled from 'styled-components';

const StyledWrapper = styled.div`
  .partial {
    color: ${(props) => props.theme.colors.text.yellow};
    opacity: 0.8;
  }

  .loading {
    color: ${(props) => props.theme.colors.text.muted};
    opacity: 0.8;
  }

  .completed {
    color: ${(props) => props.theme.colors.text.green};
    opacity: 0.8;
  }

  .failed {
    color: ${(props) => props.theme.colors.text.danger};
    opacity: 0.8;
  }

  .dragging {
    cursor: col-resize;
    user-select: none;
  }

  div.dragbar-wrapper {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 10px;
    min-width: 10px;
    cursor: col-resize;
    flex-shrink: 0;

    div.dragbar-handle {
      height: 100%;
      width: 1px;
      border-left: solid 1px ${(props) => props.theme.requestTabPanel.dragbar.border};
    }

    &:hover div.dragbar-handle {
      border-left: solid 1px ${(props) => props.theme.requestTabPanel.dragbar.activeBorder};
    }
  }
`;

export default StyledWrapper;
