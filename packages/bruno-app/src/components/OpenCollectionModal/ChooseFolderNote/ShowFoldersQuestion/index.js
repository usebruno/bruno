import Tooltip from 'ui/Tooltip';
import { getFolderName } from 'providers/ReduxStore/slices/open-collection-modal/collection-paths';
import StyledWrapper from './StyledWrapper';

const ShowFoldersQuestion = ({ folders, suffix }) => {
  const folderNames = folders.map(getFolderName);
  const folderLabel = folders.length === 1 ? 'this folder' : 'these folders';

  return (
    <StyledWrapper>
      Show{' '}
      <button
        id="choose-folder-note-folders"
        type="button"
        className="folders-to-show"
        aria-label={`${folderLabel}: ${folderNames.join(', ')}`}
        data-testid="choose-folder-note-folders"
      >
        {folderLabel}
      </button>
      <Tooltip
        anchorId="choose-folder-note-folders"
        place="top"
        content={<span className="whitespace-pre-line">{folderNames.join('\n')}</span>}
        data-testid="choose-folder-note-folder-names"
      />
      {' '}in My computer tab every time? {suffix}
    </StyledWrapper>
  );
};

export default ShowFoldersQuestion;
