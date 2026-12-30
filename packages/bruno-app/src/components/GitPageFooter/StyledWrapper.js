import styled from 'styled-components';

const StyledWrapper = styled.div`
  margin: 0 calc(-1 * var(--git-page-side-padding, 0px));
  padding-top: 0.75rem;
  padding-bottom: 0.75rem;
  padding-left: var(--git-page-side-padding, 0px);
  padding-right: var(--git-page-side-padding, 0px);
  border-top: 1px solid ${(props) => props.theme.border.border1};
`;

export default StyledWrapper;
