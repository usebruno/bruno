import styled from 'styled-components';

const StyledWrapper = styled.div`
  .git-repo-header-tile {
    width: 2.25rem;
    height: 2.25rem;
    border-radius: ${(props) => props.theme.border.radius.md};
    background: ${(props) => props.theme.background.surface0};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .git-repo-header-name {
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .git-repo-header-detail {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.muted};
  }
`;

export default StyledWrapper;
