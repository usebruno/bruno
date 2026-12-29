import { useDispatch, useSelector } from 'react-redux';
import { toggleSidebarSelection, setLastClickedSidebarUid, clearSidebarSelection } from 'providers/ReduxStore/slices/collections';
import { selectSidebarRange } from 'providers/ReduxStore/slices/collections/actions';
import { isMacOS } from 'utils/common/platform';
import { getRenderedSidebarRows } from 'hooks/useCollectionsSearch';

const isSelectionModifierPressed = (event) => (isMacOS() ? event.metaKey : event.ctrlKey);

const getRowUid = (row) => {
  if (row.kind === 'collection') return row.collectionUid;
  if (row.kind === 'example') return row.exampleUid;
  if (['folder', 'app', 'request'].includes(row.kind)) return row.itemUid;
  return null;
};

const getRenderedSidebarUids = () => getRenderedSidebarRows().map(getRowUid).filter(Boolean);

const useSidebarSelectionClick = ({ uid, searchText }) => {
  const dispatch = useDispatch();
  const selectedSidebarUids = useSelector((state) => state.collections.selectedSidebarUids);

  return (event) => {
    if (isSelectionModifierPressed(event)) {
      event.preventDefault();
      event.stopPropagation();

      dispatch(toggleSidebarSelection(uid));
      dispatch(setLastClickedSidebarUid(uid));
      return true;
    }

    if (event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      const renderedUids = searchText?.trim() ? getRenderedSidebarUids() : undefined;
      dispatch(selectSidebarRange({ uid, searchText, renderedUids }));
      return true;
    }

    if (selectedSidebarUids.length > 0) {
      dispatch(clearSidebarSelection());
    }
    dispatch(setLastClickedSidebarUid(uid));
    return false;
  };
};

export default useSidebarSelectionClick;
