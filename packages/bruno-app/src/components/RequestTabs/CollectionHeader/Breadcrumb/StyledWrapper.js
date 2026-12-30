import styled from 'styled-components';

const StyledWrapper = styled.div`
  .switcher-name {
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
    color: ${(props) => props.theme.text};

    &.scratch-collection {
      font-weight: 600;
    }
  }

  .breadcrumb-root,
  .breadcrumb-link {
    flex-shrink: 1;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;

    &:hover {
      color: ${(props) => props.theme.text};
      text-decoration: underline;
    }
  }

  .breadcrumb-folder {
    min-width: 0;
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .breadcrumb-separator {
    flex-shrink: 0;
    margin: 0 0.125rem;
    color: ${(props) => props.theme.colors.text.muted};
  }

  .breadcrumb-item {
    min-width: 0;
    max-width: 20rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: ${(props) => props.theme.text};
  }
`;

export default StyledWrapper;
