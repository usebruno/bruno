import { useCallback, useState } from 'react';
import { returnFocusTo } from '../utils/focus';
import StyledWrapper from './StyledWrapper';
import Spinner from 'ui/Spinner';

const BusyOverlay = ({ children, onCancel }) => {
  const [previouslyFocused] = useState(() => document.activeElement);

  const returnFocusOnClose = useCallback(() => () => returnFocusTo(previouslyFocused), [previouslyFocused]);

  return (
    <StyledWrapper ref={returnFocusOnClose} role="status" data-testid="open-collection-busy">
      <Spinner />
      <span className="busy-label">{children}</span>
      {onCancel && (
        <button type="button" className="text-link hover:underline" onClick={onCancel} autoFocus data-testid="open-collection-busy-cancel">
          Cancel
        </button>
      )}
    </StyledWrapper>
  );
};

export default BusyOverlay;
