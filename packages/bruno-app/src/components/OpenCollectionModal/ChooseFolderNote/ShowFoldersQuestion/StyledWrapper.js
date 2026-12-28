import styled from 'styled-components';

const StyledWrapper = styled.span`
  .folders-to-show {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: ${(props) => props.theme.textLink};
    text-decoration: underline;
    text-underline-offset: 0.125rem;
    cursor: pointer;
  }
`;

export default StyledWrapper;
