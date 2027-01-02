import styled from 'styled-components';

const StyledWrapper = styled.span`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
  min-height: 1lh;

  .subtitle-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .subtitle-manage {
    flex: none;
    border-radius: ${(props) => props.theme.border.radius.sm};
  }

  .subtitle-manage,
  .subtitle-rescan {
    &:focus-visible {
      outline: none;
      box-shadow: inset 0 0 0 0.0625rem ${(props) => props.theme.input.focusBorder};
    }
  }

  .subtitle-rescan {
    width: 1lh;
    height: 1lh;
    border-radius: ${(props) => props.theme.border.radius.sm};

    &[aria-disabled='true'] {
      cursor: default;
      background: none;
      color: ${(props) => props.theme.colors.text.muted};
    }
  }

  .rescan-icon {
    transform: scaleY(-1);

    &.scanning {
      animation: rotateCounterClockwise 1s linear infinite;
    }
  }
`;

export default StyledWrapper;
