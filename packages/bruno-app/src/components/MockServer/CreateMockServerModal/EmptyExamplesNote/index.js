import { IconAlertTriangle } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

// Always visible rather than a tooltip, so a first-time user sees why the server will be empty.
// The status region stays mounted and only its content changes: screen readers announce updates
// inside an existing live region, not a region that appears with its content already in it.
const EmptyExamplesNote = ({ isVisible }) => (
  <div role="status">
    {isVisible ? (
      <StyledWrapper className="mt-2" data-testid="mock-server-no-examples-note">
        <IconAlertTriangle size={16} strokeWidth={1.5} className="note-icon" />
        <span>This collection has no saved examples yet, so the mock server will start empty.</span>
      </StyledWrapper>
    ) : null}
  </div>
);

export default EmptyExamplesNote;
