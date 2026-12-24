import styled from 'styled-components';

const StyledWrapper = styled.div`
  position: fixed;
  inset: 0;
  z-index: 10000;
  pointer-events: none;
  user-select: none;

  @media (prefers-reduced-transparency: reduce) {
    display: none;
  }
`;

export default StyledWrapper;
