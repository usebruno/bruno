import { IconAlertTriangle } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

// Always visible rather than a tooltip, so a first-time user sees why the server will be empty.
const EmptyExamplesNote = () => (
  <StyledWrapper className="mt-2" role="note" data-testid="mock-server-no-examples-note">
    <IconAlertTriangle size={16} strokeWidth={1.5} className="note-icon" />
    <span>This collection has no saved examples yet, so the mock server will start empty.</span>
  </StyledWrapper>
);

export default EmptyExamplesNote;
