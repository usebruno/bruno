import React, { useState, forwardRef, useImperativeHandle, useRef } from 'react';
import { useDispatch } from 'react-redux';
import { IconBookmark } from '@tabler/icons';
import { addResponseExample } from 'providers/ReduxStore/slices/collections';
import { saveRequest } from 'providers/ReduxStore/slices/collections/actions';
import { insertTaskIntoQueue } from 'providers/ReduxStore/slices/app';
import toast from 'react-hot-toast';
import CreateExampleModal from 'components/ResponseExample/CreateExampleModal';
import { createResponseExample } from 'utils/responseExample';
import { getInitialExampleName } from 'utils/collections/index';
import classnames from 'classnames';
import StyledWrapper from './StyledWrapper';
import ActionIcon from 'ui/ActionIcon/index';

const getTitleText = ({ isResponseTooLarge, isStreamingResponse }) => {
  if (isStreamingResponse) {
    return 'Response Examples aren\'t supported in streaming responses yet.';
  }

  if (isResponseTooLarge) {
    return 'Response size exceeds 5MB limit. Cannot save as example.';
  }

  return 'Save current response as example';
};

const ResponseBookmark = forwardRef(({ item, collection, responseSize, children }, ref) => {
  const dispatch = useDispatch();
  const [showSaveResponseExampleModal, setShowSaveResponseExampleModal] = useState(false);
  const response = item.response || {};
  const elementRef = useRef(null);

  const isResponseTooLarge = responseSize >= 5 * 1024 * 1024;
  const isStreamingResponse = response.stream;
  const isDisabled = isResponseTooLarge || isStreamingResponse;

  useImperativeHandle(
    ref,
    () => ({
      click: () => elementRef.current?.click(),
      isDisabled
    }),
    [isDisabled]
  );

  // Only show for HTTP requests
  if (item.type !== 'http-request') {
    return null;
  }

  const handleSaveClick = (e) => {
    if (!response || response.error) {
      toast.error('No valid response to save as example');
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (isResponseTooLarge) {
      toast.error('Response size exceeds 5MB limit. Cannot save as example.');
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (isDisabled) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    setShowSaveResponseExampleModal(true);
  };

  const saveAsExample = async (name, description = '') => {
    const exampleData = createResponseExample(response, name, description);

    const existingExamples = item.draft?.examples || item.examples || [];
    const exampleIndex = existingExamples.length;
    const exampleUid = exampleData.uid;

    dispatch(
      addResponseExample({
        itemUid: item.uid,
        collectionUid: collection.uid,
        example: exampleData
      })
    );

    await dispatch(saveRequest(item.uid, collection.uid, true));

    dispatch(
      insertTaskIntoQueue({
        uid: exampleUid,
        type: 'OPEN_EXAMPLE',
        collectionUid: collection.uid,
        itemUid: item.uid,
        exampleIndex
      })
    );

    setShowSaveResponseExampleModal(false);
    toast.success(`Example "${name}" created successfully`);
  };

  const disabledMessage = getTitleText({
    isResponseTooLarge,
    isStreamingResponse
  });

  return (
    <>
      <div
        ref={elementRef}
        onClick={handleSaveClick}
        title={!children ? disabledMessage : isDisabled ? disabledMessage : null}
        className={classnames({
          'opacity-50 cursor-not-allowed': isDisabled && !children
        })}
        data-testid="response-bookmark-btn"
      >
        {children ?? (
          <StyledWrapper className="flex items-center">
            <ActionIcon className="p-1" disabled={isDisabled}>
              <IconBookmark size={16} strokeWidth={2} />
            </ActionIcon>
          </StyledWrapper>
        )}
      </div>

      <CreateExampleModal
        isOpen={showSaveResponseExampleModal}
        onClose={() => setShowSaveResponseExampleModal(false)}
        onSave={saveAsExample}
        title="Save Response as Example"
        initialName={getInitialExampleName(item)}
      />
    </>
  );
});

ResponseBookmark.displayName = 'ResponseBookmark';

export default ResponseBookmark;
