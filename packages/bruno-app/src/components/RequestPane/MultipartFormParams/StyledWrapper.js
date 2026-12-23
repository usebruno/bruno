import styled from 'styled-components';

const Wrapper = styled.div`
  .upload-btn,
  .clear-file-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    color: ${(props) => props.theme.colors.text.muted};
    background: transparent;
    border: none;
    cursor: pointer;
    border-radius: 4px;
    transition: color 0.15s ease;
    flex: 0 0 auto;

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }

  .clear-file-btn:hover {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .value-cell {
    width: 100%;

    .multipart-value {
      min-width: 0;
      height: 30px;
      /* Do not let caret scrolling push the collapsed preview out of the cell. */
      overflow: clip;
      position: relative;
      anchor-name: --multipart-value;
      anchor-scope: --multipart-value;
    }

    .value-preview {
      position: absolute;
      inset: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      line-height: 30px;
      pointer-events: none;
    }

    .multipart-value:not(:focus-within) {
      .value-preview + .value-editor {
        opacity: 0;
      }

      /* Let the table scroll while the editor is collapsed. */
      .CodeMirror-scroll {
        overflow: hidden !important;
        overscroll-behavior: auto;
      }

      .CodeMirror-vscrollbar,
      .CodeMirror-hscrollbar {
        visibility: hidden;
      }
    }

    .multipart-value:focus-within .value-preview {
      display: none;
    }

    /* Leave room below the final line and caret when scrolled to the end. */
    .value-preview + .value-editor .CodeMirror-lines {
      padding-bottom: 24px;
    }

    /* Float above adjacent rows and flip upwards near the bottom edge. */
    .multipart-value:focus-within .value-editor {
      position: fixed;
      position-anchor: --multipart-value;
      top: anchor(top);
      left: anchor(left);
      width: anchor-size(width);
      position-try-fallbacks: flip-block;
      position-visibility: anchors-visible;
      z-index: 14;
      background: ${(props) => props.theme.bg};
      outline: 1px solid ${(props) => props.theme.colors.text.muted};

      /* CodeMirror disables pointer events on overlay scrollbars until the first scroll. */
      .CodeMirror-vscrollbar,
      .CodeMirror-hscrollbar {
        pointer-events: auto !important;
      }
    }
  }
`;

export default Wrapper;
