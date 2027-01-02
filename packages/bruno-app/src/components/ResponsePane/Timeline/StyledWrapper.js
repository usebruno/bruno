import styled from 'styled-components';

const StyledWrapper = styled.div`
  position: relative;
  overflow-y: auto;
  height: 100%;
  flex: 1;

  .timeline-container {
    flex: 1;
  }

  .timeline-filter-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 0;
    flex-wrap: wrap;
    border-bottom: 1px solid ${(props) => props.theme.border.border1};
    margin-bottom: 4px;
  }

  .timeline-event {
    cursor: pointer;
  }
`;

export default StyledWrapper;
