import React from 'react';
import { useDispatch } from 'react-redux';
import StyledWrapper from './StyledWrapper';
import { clearRequestTimeline } from 'providers/ReduxStore/slices/collections/index';
import { clearStoredEntries } from 'utils/request-exchanges';

const ClearTimeline = ({ collection, item }) => {
  const dispatch = useDispatch();

  const clearResponse = () => {
    clearStoredEntries('timeline', { collectionUid: collection.uid, itemUid: item.uid }).catch((error) => console.error('Failed to clear the timeline', error));
    dispatch(
      clearRequestTimeline({
        itemUid: item.uid,
        collectionUid: collection.uid
      })
    );
  };

  return (
    <StyledWrapper className="flex items-center">
      <button type="button" onClick={clearResponse} className="text-link hover:underline whitespace-nowrap" title="Clear Timeline">
        Clear Timeline
      </button>
    </StyledWrapper>
  );
};

export default ClearTimeline;
