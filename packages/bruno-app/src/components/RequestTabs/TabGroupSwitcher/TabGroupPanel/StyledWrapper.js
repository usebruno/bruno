import styled from 'styled-components';
import { rgba } from 'polished';

const StyledWrapper = styled.div`
  width: 20rem;
  max-height: 70vh;
  overflow-y: auto;
  padding: 0.375rem;
  font-size: ${(props) => props.theme.font.size.sm};

  .tab-groups-search {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    margin-bottom: 0.375rem;
    padding: 0.25rem 0.5rem;
    border: 0.0625rem solid ${(props) => props.theme.border.border1};
    border-radius: ${(props) => props.theme.border.radius.base};
    color: ${(props) => props.theme.colors.text.muted};

    input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      background: transparent;
      color: ${(props) => props.theme.text};
    }

    button {
      display: flex;
      background: none;
      border: none;
      color: inherit;
      cursor: pointer;
    }
  }

  .tab-groups-heading {
    margin: 0.5rem 0.375rem 0.125rem;
    font-size: ${(props) => props.theme.font.size.xs};
    font-weight: 600;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .tab-groups-heading-toggle {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0;
    border: none;
    background: transparent;
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.text};
    }

    .chevron {
      transition: transform 0.12s ease;

      &.expanded {
        transform: rotate(90deg);
      }
    }

    .heading-count {
      font-weight: 400;
    }
  }

  .tab-group-row,
  .open-tab-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.125rem;
    border-radius: ${(props) => props.theme.border.radius.base};
    cursor: pointer;

    &:hover,
    &.highlighted {
      background: ${(props) => props.theme.dropdown.hoverBg};
    }
  }

  .tab-group-row {
    padding: 0.375rem 0.5rem;

    &.active {
      color: ${(props) => props.theme.dropdown.selectedColor};
      background: ${(props) => rgba(props.theme.dropdown.selectedColor, 0.07)};

      .tab-group-icon {
        color: ${(props) => props.theme.dropdown.selectedColor};
      }
    }

    .tab-group-close {
      display: none;
    }

    &:hover .tab-group-close,
    &:focus-within .tab-group-close {
      display: flex;
    }
  }

  .tab-group-icon {
    display: flex;
    width: 1.125rem;
    justify-content: center;
    flex-shrink: 0;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .tab-group-text {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    line-height: 1.35;
  }

  .tab-group-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-group-count {
    font-size: ${(props) => props.theme.font.size.xs};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .tab-group-close,
  .open-tab-close {
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: ${(props) => props.theme.border.radius.sm};
    color: ${(props) => props.theme.colors.text.muted};
    cursor: pointer;
  }

  .tab-group-close {
    padding: 0.125rem;
    background: transparent;

    &:hover {
      color: ${(props) => props.theme.text};
      background: ${(props) => rgba(props.theme.dropdown.selectedColor, 0.12)};
    }
  }

  .open-tab-row {
    position: relative;
    min-height: 1.875rem;
    padding: 0.3125rem 2rem 0.3125rem 0.5rem;
  }

  .open-tab-method {
    flex-shrink: 0;
    min-width: 1.125rem;
    font-size: ${(props) => props.theme.font.size.xs};
    text-transform: uppercase;
  }

  .open-tab-icon {
    color: ${(props) => props.theme.primary.text};
  }

  .open-tab-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .open-tab-name-context {
    margin-left: 0.25rem;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .open-tab-draft {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .open-tab-close {
    position: absolute;
    right: 0.5rem;
    top: 50%;
    transform: translateY(-50%);
    display: none;
    width: 1.125rem;
    height: 1.125rem;
    background: ${(props) => props.theme.dropdown.hoverBg};

    &:hover {
      background: ${(props) => props.theme.requestTabs.icon.hoverBg};
      color: ${(props) => props.theme.text};
    }
  }

  .open-tab-row:hover .open-tab-close,
  .open-tab-row:focus-within .open-tab-close {
    display: flex;
  }

  .tab-groups-empty {
    padding: 0.5rem;
    color: ${(props) => props.theme.colors.text.muted};
  }
`;

export default StyledWrapper;
