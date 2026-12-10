// Copied from components/RunnerResults/RunConfigurationPanel/StyledWrapper.jsx so the
// load-test request list looks and behaves exactly like the Runner's.
import styled from 'styled-components';

const StyledWrapper = styled.div`
  background-color: ${(props) => props.theme.bg};
  height: 100%;
  display: flex;
  flex-direction: column;
  width: 100%;
  overflow: hidden;

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    background-color: ${(props) => props.theme.background.mantle};
    border-bottom: 1px solid ${(props) => props.theme.border.border0};

    .counter {
      font-size: ${(props) => props.theme.font.size.sm};
      font-weight: 500;
      color: ${(props) => props.theme.colors.text.subtext0};
    }

    .actions {
      display: flex;
      align-items: center;
    }
  }

  .request-list {
    flex: 1;
    overflow-y: auto;

    &::-webkit-scrollbar {
      width: 6px;
    }

    &::-webkit-scrollbar-track {
      background: transparent;
    }

    &::-webkit-scrollbar-thumb {
      background-color: ${(props) => props.theme.console.scrollbarThumb};
      border-radius: 3px;
    }

    .loading-message,
    .empty-message {
      padding: 0.75rem;
      color: ${(props) => props.theme.colors.text.muted};
      font-size: ${(props) => props.theme.font.size.base};
    }

    .requests-container {
      padding: 0.5rem;
      position: relative;
    }
  }

  .request-item {
    display: flex;
    align-items: center;
    padding: 0.5rem;
    border-radius: 4px;
    margin-bottom: 0.25rem;
    position: relative;
    height: 2.5rem;
    border: 1px solid transparent;
    background-color: ${(props) => props.theme.bg};
    transition: transform 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;

    &.is-selected {
      background-color: ${(props) => props.theme.background.mantle};
      border-color: ${(props) => props.theme.border.border0};

      .checkbox {
        background-color: ${(props) => props.theme.primary.solid};
        border-color: ${(props) => props.theme.primary.solid};
      }

      .checkbox-icon {
        color: ${(props) => props.theme.bg};
      }
    }

    &.is-disabled {
      opacity: 0.4;
      pointer-events: none;
      user-select: none;

      .drag-handle {
        visibility: hidden;
      }

      .checkbox-container {
        cursor: default;

        .checkbox {
          border-color: ${(props) => props.theme.border.border2};
          background-color: ${(props) => props.theme.background.surface0};

          &:hover {
            border-color: ${(props) => props.theme.border.border2};
          }
        }
      }
    }

    &.is-dragging {
      opacity: 0.5;
      background-color: ${(props) => props.theme.bg};
      border: 1px dashed ${(props) => props.theme.sidebar.dragbar};
      transform: scale(0.98);
      box-shadow: ${(props) => props.theme.shadow.md};
      z-index: 5;
    }

    &::before,
    &::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      height: 2px;
      background: ${(props) => props.theme.dragAndDrop?.border || props.theme.textLink};
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease;
    }

    &::before {
      top: -1px;
    }

    &::after {
      bottom: -1px;
    }

    &.drop-target-above {
      &::before {
        opacity: 1;
        height: 2px;
        background: ${(props) => props.theme.dragAndDrop?.border || props.theme.textLink};
      }
    }

    &.drop-target-below {
      &::after {
        opacity: 1;
        height: 2px;
        background: ${(props) => props.theme.dragAndDrop?.border || props.theme.textLink};
      }
    }

    .drag-handle {
      cursor: grab;
      margin-right: 0.25rem;
      color: ${(props) => props.theme.sidebar.muted};
      display: flex;
      align-items: center;
      transition: color 0.15s ease;

      &:hover {
        color: ${(props) => props.theme.text};
      }

      &:active {
        cursor: grabbing;
        color: ${(props) => props.theme.textLink};
      }
    }

    .checkbox-container {
      cursor: pointer;
      margin-right: 0.5rem;

      .checkbox {
        width: 1rem;
        height: 1rem;
        border: 1px solid ${(props) => props.theme.border.border2};
        border-radius: 3px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.1s ease;

        &:hover {
          border-color: ${(props) => props.theme.primary.solid};
        }
      }
    }

    .method {
      font-family: monospace;
      font-size: ${(props) => props.theme.font.size.base};
      font-weight: 500;
      margin-right: 0.5rem;
      min-width: 3rem;
      color: ${(props) => props.theme.sidebar.muted}; // Default color for unknown methods

      &.method-get {
        color: ${(props) => props.theme.request.methods.get};
      }

      &.method-post {
        color: ${(props) => props.theme.request.methods.post};
      }

      &.method-put {
        color: ${(props) => props.theme.request.methods.put};
      }

      &.method-delete {
        color: ${(props) => props.theme.request.methods.delete};
      }

      &.method-patch {
        color: ${(props) => props.theme.request.methods.patch};
      }

      &.method-options {
        color: ${(props) => props.theme.request.methods.options};
      }

      &.method-head {
        color: ${(props) => props.theme.request.methods.head};
      }

      &.method-grpc {
        color: ${(props) => props.theme.request.grpc};
      }

      &.method-ws {
        color: ${(props) => props.theme.request.ws};
      }

      &.method-gql {
        color: ${(props) => props.theme.request.gql};
      }
    }

    .request-name {
      flex: 1;
      font-size: ${(props) => props.theme.font.size.base};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;

      .folder-path {
        margin-left: 0.5rem;
        font-size: ${(props) => props.theme.font.size.base};
        color: ${(props) => props.theme.sidebar.muted};
      }
    }
  }
`;

export default StyledWrapper;
