import styled from 'styled-components';

const Wrapper = styled.div`
  width: 100%;
  display: flex;
  align-items: center;
  min-width: 0;
  position: relative;

  .file-chips-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }

  /* Sizes the Chip inside; see MIN_CHIP_W in index.js */
  .file-chip {
    display: inline-flex;
    flex: 0 1 auto;
    min-width: 75px;
    max-width: 140px;
  }

  .upload-btn {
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
    margin-left: auto;

    &:hover {
      color: ${(props) => props.theme.text};
    }
  }
`;

export const OverflowList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  max-height: 260px;
  overflow-y: auto;
  min-width: 220px;
  max-width: 360px;

  .overflow-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border-radius: 4px;
    background: transparent;
    font-size: 12px;
    line-height: 1.2;
    color: ${(props) => props.theme.text};

    &:hover {
      background: ${(props) => props.theme.requestTabs.icon.hoverBg};
    }
  }

  .overflow-row-icon {
    flex: 0 0 auto;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .overflow-row-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .overflow-row-remove {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    color: ${(props) => props.theme.colors.text.muted};
    background: transparent;
    border: none;
    cursor: pointer;
    border-radius: 3px;
    flex: 0 0 auto;

    &:hover {
      color: ${(props) => props.theme.colors.text.danger};
    }
  }
`;

export default Wrapper;
