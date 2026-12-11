import styled from 'styled-components';
import { IMPORT_COLLECTION_SELECTION_WIDTH } from 'components/SelectionList/constants';

const StyledWrapper = styled.div`
  width: ${IMPORT_COLLECTION_SELECTION_WIDTH};
  max-width: 100%;

  .listgroup {
    max-height: 320px;
    overflow-y: auto;
  }

  .listgroup-item {
    align-items: center;
  }

  .row-name {
    color: ${(props) => props.theme.text};
  }

  .row-path,
  .row-meta {
    font-size: ${(props) => props.theme.font.size.sm};
    color: ${(props) => props.theme.colors.text.muted};
  }

  .row-meta {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
`;

export default StyledWrapper;
