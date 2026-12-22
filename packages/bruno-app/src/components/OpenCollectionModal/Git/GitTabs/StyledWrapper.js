import styled from 'styled-components';

const StyledWrapper = styled.div`
  .git-tabs {
    gap: 1.5rem;
    border-bottom: 1px solid ${(props) => props.theme.border.border1};
  }

  .git-tabs .tab {
    display: flex;
    align-items: center;
    height: 2.25rem;
    margin-bottom: -1px;
    font-size: ${(props) => props.theme.font.size.base};
    color: ${(props) => props.theme.colors.text.muted};
    border-bottom: 2px solid transparent;
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.tabs.active.color};
    }

    &.active {
      font-weight: 600;
      color: ${(props) => props.theme.tabs.active.color};
      border-bottom-color: ${(props) => props.theme.tabs.active.border};
    }

    &[aria-disabled='true'],
    &[aria-disabled='true']:hover {
      color: ${(props) => props.theme.colors.text.subtext0};
      opacity: 0.5;
      cursor: not-allowed;
    }
  }
`;

export default StyledWrapper;
