import styled from 'styled-components';

const StyledWrapper = styled.span`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
  min-height: 1.5rem;

  .subtitle-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .subtitle-manage {
    flex: none;
  }

  .subtitle-rescan {
    border-radius: ${(props) => props.theme.border.radius.sm};

    &[aria-disabled='true'] {
      cursor: default;
      background: none;
      color: ${(props) => props.theme.colors.text.muted};
    }
  }
`;

export default StyledWrapper;
