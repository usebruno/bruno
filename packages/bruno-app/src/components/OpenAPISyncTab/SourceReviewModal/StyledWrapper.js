import styled from 'styled-components';

const StyledWrapper = styled.div`
  .source-review-description {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.subtext0};
  }

  .source-review-url {
    background: ${(props) => props.theme.background.mantle};
    color: ${(props) => props.theme.text};
  }

  .source-review-warning {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.warning};
  }
`;

export default StyledWrapper;
