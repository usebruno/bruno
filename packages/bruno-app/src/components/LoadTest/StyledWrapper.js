import styled from 'styled-components';

const StyledWrapper = styled.div`
  .textbox {
    padding: 0.2rem 0.5rem;
    outline: none;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.sm};
    background-color: ${(props) => props.theme.input.bg};
    border: 1px solid ${(props) => props.theme.input.border};
    height: 1.875rem;

    &:focus {
      border-color: ${(props) => props.theme.input.focusBorder};
    }
  }

  .field-label {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .stat {
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.base};
  }

  .stat-label {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .text-pass {
    color: ${(props) => props.theme.colors.text.green};
  }

  .text-fail {
    color: ${(props) => props.theme.colors.text.danger};
  }

  .text-muted {
    color: ${(props) => props.theme.colors.text.muted};
  }

  .warning {
    color: ${(props) => props.theme.status.warning.text};
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: ${(props) => props.theme.font.size.sm};

    th,
    td {
      padding: 0.35rem 0.5rem;
      text-align: right;
      border-bottom: 1px solid ${(props) => props.theme.border.border1};
    }

    th:first-child,
    td:first-child {
      text-align: left;
    }

    th {
      font-weight: 500;
      color: ${(props) => props.theme.colors.text.muted};
    }
  }

  .chart-title {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 500;
  }

  .chart-meta {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
    font-variant-numeric: tabular-nums;
  }

  .chart-y-axis {
    width: 56px;
    height: 120px;
    padding-right: 6px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: flex-end;
    font-size: 10px;
    line-height: 1;
    color: ${(props) => props.theme.colors.text.muted};
    font-variant-numeric: tabular-nums;
  }

  .chart-plot {
    position: relative;
    flex: 1;
    height: 120px;
    cursor: crosshair;
  }

  .chart-svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .chart-grid {
    stroke: ${(props) => props.theme.border.border1};
    stroke-width: 1;
  }

  .chart-series {
    stroke: ${(props) => props.theme.textLink};
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }

  .chart-reference {
    stroke: ${(props) => props.theme.colors.text.muted};
    stroke-width: 1;
  }

  .chart-reference-label {
    position: absolute;
    right: 0;
    transform: translateY(calc(100% + 2px));
    padding: 0 2px;
    background-color: ${(props) => props.theme.bg};
    font-size: 10px;
    color: ${(props) => props.theme.colors.text.muted};
    pointer-events: none;
  }

  .chart-crosshair {
    stroke: ${(props) => props.theme.colors.text.muted};
    stroke-width: 1;
  }

  .chart-marker {
    position: absolute;
    width: 8px;
    height: 8px;
    margin-left: -4px;
    margin-bottom: -4px;
    border-radius: 50%;
    background-color: ${(props) => props.theme.textLink};
    box-shadow: 0 0 0 2px ${(props) => props.theme.bg};
    pointer-events: none;
  }

  .chart-x-axis {
    margin-left: 56px;
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .status-chip {
    padding: 0 6px;
    border: 1px solid currentColor;
    border-radius: ${(props) => props.theme.border.radius.sm};
    font-size: ${(props) => props.theme.font.size.xs};
    font-variant-numeric: tabular-nums;
  }

  .link-button {
    color: ${(props) => props.theme.textLink};
    background: none;
    border: none;
    cursor: pointer;
  }

  .error-list {
    font-size: ${(props) => props.theme.font.size.xs};
  }

  .chart-axis {
    stroke: ${(props) => props.theme.border.border1};
  }

  .load-test-columns {
    display: grid;
    grid-template-columns: minmax(320px, 3fr) minmax(280px, 2fr);
    gap: 1.25rem;
    align-items: start;

    @media (max-width: 900px) {
      grid-template-columns: 1fr;
    }
  }

  .run-order {
    min-width: 0;
  }

  .run-order-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem 0.5rem;
    border-bottom: 1px solid ${(props) => props.theme.border.border1};
  }

  .runner-list {
    height: 420px;
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.base};
    overflow: hidden;
  }

  .run-order-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.3rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-bottom: 1px solid transparent;
    border-top: 2px solid transparent;

    &:hover .row-actions {
      visibility: visible;
    }

    &.is-dragging {
      opacity: 0.4;
    }

    &.is-over {
      border-top-color: ${(props) => props.theme.input.focusBorder};
    }

    &.is-excluded .request-name {
      opacity: 0.5;
    }

    .drag-handle {
      cursor: grab;
      color: ${(props) => props.theme.colors.text.muted};
    }

    .position {
      width: 1.25rem;
      text-align: right;
      font-size: ${(props) => props.theme.font.size.xs};
    }

    .row-actions {
      visibility: hidden;
      display: flex;
      gap: 0.125rem;

      button {
        padding: 0.125rem;
        border-radius: ${(props) => props.theme.border.radius.sm};
        color: ${(props) => props.theme.colors.text.muted};

        &:disabled {
          opacity: 0.3;
        }
      }
    }
  }

  .request-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;

    .folder-path {
      margin-left: 0.5rem;
      font-size: ${(props) => props.theme.font.size.xs};
    }
  }

  .method {
    width: 2.75rem;
    flex-shrink: 0;
    font-size: ${(props) => props.theme.font.size.xs};
    font-weight: 600;

    &.method-get { color: ${(props) => props.theme.request.methods.get}; }
    &.method-post { color: ${(props) => props.theme.request.methods.post}; }
    &.method-put { color: ${(props) => props.theme.request.methods.put}; }
    &.method-delete { color: ${(props) => props.theme.request.methods.delete}; }
    &.method-patch { color: ${(props) => props.theme.request.methods.patch}; }
    &.method-options { color: ${(props) => props.theme.request.methods.options}; }
    &.method-head { color: ${(props) => props.theme.request.methods.head}; }
    &.method-gql { color: ${(props) => props.theme.request.gql}; }
  }

  .extra-requests {
    border: 1px dashed ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.sm};
    padding: 0.375rem 0.5rem;

    .extra-title {
      font-size: ${(props) => props.theme.font.size.xs};
      color: ${(props) => props.theme.colors.text.muted};
      margin-bottom: 0.25rem;
    }

    .extra-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: ${(props) => props.theme.font.size.sm};
      padding: 0.125rem 0;

      button {
        color: ${(props) => props.theme.colors.text.muted};
      }
    }
  }

  .pill-button {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.125rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.sm};

    &:disabled {
      opacity: 0.5;
    }
  }

  .link-button {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};

    &:hover:not(:disabled) {
      text-decoration: underline;
    }
  }

  .shared-sandbox {
    code {
      font-size: 0.7rem;
      padding: 0 0.2rem;
      border-radius: 3px;
      background: rgba(128, 128, 128, 0.15);
    }

    summary {
      cursor: pointer;
    }
  }

  .segmented {
    display: inline-flex;
    align-self: flex-start;
    border: 1px solid ${(props) => props.theme.border?.border1 || props.theme.input?.border || 'rgba(128, 128, 128, 0.3)'};
    border-radius: 6px;
    overflow: hidden;

    button {
      padding: 0.3rem 0.85rem;
      font-size: 0.8125rem;
      background: transparent;
      color: inherit;
      opacity: 0.75;
    }

    button + button {
      border-left: 1px solid ${(props) => props.theme.border?.border1 || props.theme.input?.border || 'rgba(128, 128, 128, 0.3)'};
    }

    button.active {
      opacity: 1;
      font-weight: 500;
      background: ${(props) => props.theme.sidebar?.collection?.item?.activeBg || 'rgba(128, 128, 128, 0.15)'};
    }
  }

  .preview-box {
    border-radius: ${(props) => props.theme.border.radius.base};
    border: 1px solid ${(props) => props.theme.border.border1};
    padding: 0.75rem;
  }

  .profile-preview {
    min-height: 2.5rem;

    .preview-area {
      fill: ${(props) => props.theme.colors.text.muted};
      fill-opacity: 0.12;
    }

    .preview-line {
      stroke: ${(props) => props.theme.colors.text.muted};
      stroke-opacity: 0.45;
      stroke-width: 3;
    }
  }

  .textbox.with-suffix {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }

  .suffix {
    display: flex;
    align-items: center;
    padding: 0 0.5rem;
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
    border: 1px solid ${(props) => props.theme.input.border};
    border-left: none;
    border-radius: 0 ${(props) => props.theme.border.radius.sm} ${(props) => props.theme.border.radius.sm} 0;
  }

  details.section > summary {
    cursor: pointer;
    font-size: ${(props) => props.theme.font.size.sm};
    user-select: none;
  }

  .select-menu-field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    text-align: left;

    &:disabled {
      opacity: 0.6;
    }
  }

  .select-menu-inline {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: ${(props) => props.theme.font.size.sm};
    padding: 0.125rem 0.25rem;
    border-radius: ${(props) => props.theme.border.radius.sm};

    &:hover:not(:disabled) {
      background: ${(props) => props.theme.sidebar?.collection?.item?.hoverBg || 'transparent'};
    }

    &:disabled {
      opacity: 0.5;
    }
  }

  .status-pill {
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    font-weight: 500;
    border: 1px solid ${(props) => props.theme.border.border1};

    &.status-running,
    &.status-starting {
      color: ${(props) => props.theme.status.success.text};
    }

    &.status-failed {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }

  .summary-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 1.25rem 2.5rem;
    padding: 0.875rem 1rem;
    border-radius: ${(props) => props.theme.border.radius.base};
    background: ${(props) => props.theme.sidebar?.bg || 'transparent'};

    .summary-label {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      font-size: ${(props) => props.theme.font.size.xs};
      color: ${(props) => props.theme.colors.text.muted};
    }

    .summary-info {
      display: inline-flex;
      cursor: help;
    }

    .summary-value {
      font-size: 1.05rem;
      margin-top: 0.25rem;
    }
  }

  .load-test-chart {
    .reset-button {
      font-size: ${(props) => props.theme.font.size.sm};
      padding: 0.125rem 0.5rem;
      border-radius: ${(props) => props.theme.border.radius.sm};
      background: ${(props) => props.theme.sidebar?.bg || 'transparent'};
    }

    svg {
      display: block;
      overflow: visible;
    }

    text {
      font-size: 11px;
    }

    .axis-line {
      stroke: ${(props) => props.theme.border.border1};
    }

    .axis-time {
      fill: ${(props) => props.theme.colors.text.muted};
    }

    .axis-percent {
      fill: #c0392b;
    }

    .axis-ms {
      fill: #3b6fd6;
    }

    .axis-rps {
      fill: #b8902a;
    }

    .series-line {
      stroke-width: 2;
      stroke-linejoin: round;

      &.dotted {
        stroke-dasharray: 2 4;
        stroke-linecap: round;
      }
    }

    .series-rps { stroke: #d4a237; background-color: #d4a237; fill: #d4a237; }
    .series-latency { stroke: #4a86e8; background-color: #4a86e8; fill: #4a86e8; }
    .series-errors { stroke: #d9534f; background-color: #d9534f; fill: #d9534f; }
    .series-users { stroke: #c8c8c8; background-color: #c8c8c8; fill: #c8c8c8; }
    .series-cpu { stroke: #5bbfb3; background-color: #5bbfb3; fill: #5bbfb3; }
    .series-memory { stroke: #9b8be0; background-color: #9b8be0; fill: #9b8be0; }

    path.series-line {
      fill: none;
      background-color: transparent;
    }

    .crosshair {
      stroke: ${(props) => props.theme.colors.text.muted};
      stroke-width: 1;
    }

    .series-dot {
      stroke: ${(props) => props.theme.bg};
      stroke-width: 2;
    }

    .chart-tooltip {
      position: absolute;
      min-width: 240px;
      padding: 0.5rem 0.75rem;
      font-size: ${(props) => props.theme.font.size.sm};
      pointer-events: none;
      border-radius: ${(props) => props.theme.border.radius.base};
      border: 1px solid ${(props) => props.theme.border.border1};
      background: ${(props) => props.theme.bg};
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);

      .tooltip-title {
        font-weight: 600;
        margin-bottom: 0.375rem;
      }

      .tooltip-row {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.125rem 0;
      }

      .tooltip-value {
        font-variant-numeric: tabular-nums;
      }
    }

    .legend-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      font-size: ${(props) => props.theme.font.size.xs};

      &.is-off {
        opacity: 0.4;
      }
    }

    .legend-swatch {
      width: 16px;
      height: 3px;
      border-radius: 2px;

      &.dotted {
        background: none !important;
        border-top: 3px dotted;
        height: 0;
      }

      &.dotted.series-cpu { border-color: #5bbfb3; }
      &.dotted.series-memory { border-color: #9b8be0; }
    }
  }

  .select-menu-search {
    width: 100%;
    padding: 0.375rem 0.5rem;
    outline: none;
    background: transparent;
    font-size: ${(props) => props.theme.font.size.sm};
    border-bottom: 1px solid ${(props) => props.theme.border.border1};
  }

  .request-table-card {
    border: 1px solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.base};
    padding: 0.875rem 1rem;

    .columns-button {
      background: ${(props) => props.theme.sidebar?.bg || 'transparent'};
      padding: 0.25rem 0.625rem;
    }
  }

  .request-table-wrapper {
    overflow-x: auto;
    max-height: 420px;
    overflow-y: auto;
  }

  .request-table {
    min-width: 1100px;

    th {
      white-space: nowrap;
      padding: 0.5rem 0.75rem;
      position: sticky;
      top: 0;
      background: ${(props) => props.theme.bg};
    }

    td {
      padding: 0.6rem 0.75rem;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .request-cell {
      display: flex;
      align-items: center;
      gap: 0.5rem;

      .method {
        width: auto;
      }
    }

    .cell-error {
      background: rgba(217, 83, 79, 0.25);
    }
  }

  .preview-area-box {
    padding-top: 2px;

    .preview-max-label {
      position: absolute;
      top: 22px;
      left: 6px;
      font-size: ${(props) => props.theme.font.size.xs};
      color: ${(props) => props.theme.colors.text.muted};
      pointer-events: none;
    }

    .preview-marker-line {
      stroke: ${(props) => props.theme.colors.text.muted};
      stroke-dasharray: 3 3;
      stroke-width: 1;
    }

    .preview-marker {
      position: absolute;
      top: 0;
      transform: translateX(-50%);
      cursor: ew-resize;
      touch-action: none;
      padding: 0;
      background: none;
      line-height: 0;

      .marker-shape {
        fill: ${(props) => props.theme.bg};
        stroke: #4a86e8;
        stroke-width: 1.5;
      }

      .marker-lines {
        stroke: #4a86e8;
        stroke-width: 1.2;
      }

      &.is-dragging .marker-shape,
      &:focus-visible .marker-shape {
        fill: rgba(74, 134, 232, 0.15);
      }

      &:disabled {
        cursor: default;
        opacity: 0.6;
      }
    }
  }

  .machine-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    font-size: ${(props) => props.theme.font.size.sm};
    border-radius: ${(props) => props.theme.border.radius.base};
    color: ${(props) => props.theme.status.warning.text};
    background: ${(props) => props.theme.status.warning.background || 'rgba(234, 179, 8, 0.12)'};
    border: 1px solid ${(props) => props.theme.status.warning.border || 'rgba(234, 179, 8, 0.35)'};

    .banner-button {
      padding: 0.125rem 0.625rem;
      border-radius: ${(props) => props.theme.border.radius.sm};
      border: 1px solid currentColor;
      white-space: nowrap;
    }
  }

  .group-tabs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    border-bottom: 1px solid ${(props) => props.theme.border.border1};

    .group-tab {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      max-width: 12rem;
      padding: 0.375rem 0.625rem;
      font-size: ${(props) => props.theme.font.size.sm};
      color: ${(props) => props.theme.colors.text.muted};
      border-bottom: 2px solid transparent;
      margin-bottom: -1px;

      &.is-active {
        color: ${(props) => props.theme.text};
        border-bottom-color: ${(props) => props.theme.primary?.solid || props.theme.input.focusBorder};
        font-weight: 500;
      }

      .group-share {
        font-size: ${(props) => props.theme.font.size.xs};
        padding: 0 0.375rem;
        border-radius: 999px;
        background: ${(props) => props.theme.sidebar?.bg || 'transparent'};
      }
    }

    .group-add {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.25rem 0.5rem;
      font-size: ${(props) => props.theme.font.size.xs};
      color: ${(props) => props.theme.colors.text.muted};

      &:disabled {
        opacity: 0.5;
      }
    }
  }

  .group-menu-button {
    padding: 0.375rem;
    border-radius: ${(props) => props.theme.border.radius.sm};
    border: 1px solid ${(props) => props.theme.border.border1};
    line-height: 0;
  }

  .request-table {
    .group-row td {
      font-weight: 500;
      background: ${(props) => props.theme.sidebar?.bg || 'transparent'};
    }

    .in-group .request-cell {
      padding-left: 1.75rem;
    }
  }
`;

export default StyledWrapper;
