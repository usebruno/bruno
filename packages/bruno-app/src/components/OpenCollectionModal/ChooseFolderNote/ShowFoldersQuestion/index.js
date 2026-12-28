import ToolHint from 'components/ToolHint';
import { getFolderName } from 'providers/ReduxStore/slices/open-collection-modal/collection-paths';
import StyledWrapper from './StyledWrapper';

const ShowFoldersQuestion = ({ folders, suffix }) => {
  const folderNames = folders.map(getFolderName);
  const folderLabel = folders.length === 1 ? 'this folder' : 'these folders';

  return (
    <StyledWrapper>
      Show{' '}
      <ToolHint
        anchorSelect="#choose-folder-note-folders"
        place="bottom"
        tooltipStyle={{ whiteSpace: 'pre-line' }}
        tooltipTestId="choose-folder-note-folder-names"
      >
        <button
          id="choose-folder-note-folders"
          type="button"
          className="folders-to-show"
          aria-label={`${folderLabel}: ${folderNames.join(', ')}`}
          data-tooltip-content={folderNames.join('\n')}
          data-testid="choose-folder-note-folders"
        >
          {folderLabel}
        </button>
      </ToolHint>
      {' '}in My computer tab every time? {suffix}
    </StyledWrapper>
  );
};

export default ShowFoldersQuestion;
