import styled from 'styled-components';

export const Toolbar = styled.div`
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border-radius: 10px;
  background-color: rgba(28, 28, 30, 0.94);
  color: #f5f5f7;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  pointer-events: auto;
  z-index: 20001;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
`;

export const ToolbarReadout = styled.span`
  padding: 0 6px;
  color: rgba(255, 255, 255, 0.72);
  white-space: nowrap;
`;

export const ToolbarDivider = styled.div`
  width: 1px;
  align-self: stretch;
  margin: 4px 8px;
  background-color: rgba(255, 255, 255, 0.22);
  flex-shrink: 0;
`;

export const ToolbarActions = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

export const ToolbarIconButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #f5f5f7;
  cursor: pointer;

  &:hover {
    background-color: rgba(255, 255, 255, 0.12);
  }

  &:focus-visible {
    outline: 2px solid rgba(255, 255, 255, 0.5);
    outline-offset: 1px;
  }
`;

/** QuickTime-style prominent capture control: light ring on dark bar */
export const CaptureHighlightButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin-left: 4px;
  padding: 0;
  border: none;
  border-radius: 50%;
  cursor: pointer;
  color: #1c1c1e;
  background: linear-gradient(180deg, #ffffff 0%, #e8e8ed 100%);
  box-shadow:
    0 0 0 2px rgba(255, 255, 255, 0.35),
    0 2px 8px rgba(0, 0, 0, 0.35);

  &:hover {
    background: linear-gradient(180deg, #ffffff 0%, #f2f2f7 100%);
    box-shadow:
      0 0 0 3px rgba(255, 255, 255, 0.45),
      0 2px 10px rgba(0, 0, 0, 0.4);
  }

  &:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 2px;
  }
`;
