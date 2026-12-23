import { IconInfoCircle } from '@tabler/icons';
import Tooltip from 'ui/Tooltip';
import useKeybindingDisplayText from 'hooks/useKeybindingDisplayText';
import StyledWrapper from './StyledWrapper';

const HINT_TEXT = 'Select a Bruno collection folder manually';

const ChooseFolderHint = ({ id }) => {
  const shortcut = useKeybindingDisplayText()('openCollection');
  const text = shortcut ? `${HINT_TEXT} (${shortcut})` : HINT_TEXT;

  return (
    <StyledWrapper>
      <Tooltip
        content={text}
        data-testid={id}
        place="bottom-end"
        offset={6}
      >
        <IconInfoCircle size={13} strokeWidth={1.75} className="choose-folder-hint-icon" aria-hidden="true" />
      </Tooltip>
      <span id={`${id}-text`} hidden>{text}</span>
    </StyledWrapper>
  );
};

export default ChooseFolderHint;
