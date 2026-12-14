import styled from 'styled-components';

const StyledWrapper = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  color: ${(props) => props.theme.status.warning.text};
  background-color: ${(props) => props.theme.status.warning.background};
  border: 1px solid ${(props) => props.theme.status.warning.border};
  border-radius: ${(props) => props.theme.border.radius.base};
  padding: 0.5rem 0.625rem;
  font-size: ${(props) => props.theme.font.size.sm};
  line-height: 1.4;

  .note-icon {
    flex-shrink: 0;
    margin-top: 1px;
  }
`;

export default StyledWrapper;
