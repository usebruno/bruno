import React, { useEffect, useRef } from 'react';
import { IconRefresh } from '@tabler/icons';
import { useDispatch, useSelector } from 'react-redux';
import { cancelRequest } from 'providers/ReduxStore/slices/collections/actions';
import StopWatch from '../../StopWatch';
import StyledWrapper from './StyledWrapper';
import Button from 'ui/Button/index';

const ResponseLoadingOverlay = ({ item, collection }) => {
  const dispatch = useDispatch();
  const preferences = useSelector((state) => state.app.preferences);
  const isVerticalLayout = preferences?.layout?.responsePaneOrientation === 'vertical';
  const previewRef = useRef(null);
  const followOutput = useRef(true);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) {
      followOutput.current = true;
    } else if (followOutput.current) {
      preview.scrollTop = preview.scrollHeight;
    }
  }, [item.htmlPreview]);

  const handleCancelRequest = () => {
    dispatch(cancelRequest(item.cancelTokenUid, item, collection));
  };

  if (item.htmlPreview) {
    return (
      <StyledWrapper className="flex flex-col gap-2 p-3">
        <div className="flex items-center gap-3">
          <span>Receiving HTML</span>
          <StopWatch startTime={item.requestStartTime} />
          <Button color="secondary" size="sm" onClick={handleCancelRequest}>Cancel Request</Button>
        </div>
        <pre
          ref={previewRef}
          data-testid="html-response-preview"
          className="flex-1 overflow-auto whitespace-pre-wrap break-all"
          onScroll={({ currentTarget }) => {
            const { scrollHeight, scrollTop, clientHeight } = currentTarget;
            followOutput.current = scrollHeight - scrollTop - clientHeight <= 1;
          }}
        >
          {item.htmlPreview}
        </pre>
      </StyledWrapper>
    );
  }

  return (
    <StyledWrapper className={`w-full ${isVerticalLayout ? 'vertical-layout' : ''}`}>
      <div className="overlay">
        <div style={{ marginBottom: 15, fontSize: 26 }}>
          <div style={{ display: 'inline-block', fontSize: 20, marginLeft: 5, marginRight: 5 }}>
            <StopWatch startTime={item?.requestStartTime} />
          </div>
        </div>
        <IconRefresh size={24} className="loading-icon" />
        <Button
          color="secondary"
          size="sm"
          onClick={handleCancelRequest}
          className="mt-4"
        >
          Cancel Request
        </Button>
      </div>
    </StyledWrapper>
  );
};

export default ResponseLoadingOverlay;
