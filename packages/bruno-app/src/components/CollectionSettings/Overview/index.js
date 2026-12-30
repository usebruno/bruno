import { useRef } from 'react';
import StyledWrapper from './StyledWrapper';
import Docs from '../Docs';
import Info from './Info';
import { IconBox } from '@tabler/icons';
import RequestsNotLoaded from './RequestsNotLoaded';
import { useDragResize } from 'hooks/useDragResize';
import { usePersistedState } from 'hooks/usePersistedState';

const MIN_INFO_PANE_WIDTH = 240;
const MIN_DOCS_PANE_WIDTH = 320;
const DIVIDER_WIDTH = 10;

const Overview = ({ collection }) => {
  const containerRef = useRef(null);
  const [infoPaneWidth, setInfoPaneWidth] = usePersistedState({ key: 'collection-overview-info-pane-width', default: null });
  const { dragging, dragWidth, dragbarProps } = useDragResize({
    containerRef,
    width: infoPaneWidth,
    onWidthChange: setInfoPaneWidth,
    minLeft: MIN_INFO_PANE_WIDTH,
    minRight: MIN_DOCS_PANE_WIDTH + DIVIDER_WIDTH
  });

  const effectiveWidth = dragging ? dragWidth : infoPaneWidth;
  const infoPaneStyle = effectiveWidth != null
    ? { width: `${effectiveWidth}px`, flexShrink: 0 }
    : { flex: '2 1 0%', minWidth: 0 };

  return (
    <StyledWrapper className="h-full overflow-hidden">
      <div ref={containerRef} className={`flex h-full ${dragging ? 'dragging' : ''}`}>
        <div className="overflow-y-auto overflow-x-clip text-ellipsis pr-2" style={infoPaneStyle}>
          <div className="flex gap-2 items-center min-w-0">
            <IconBox size={20} stroke={1.5} className="flex-shrink-0" />
            <span className="overflow-hidden text-lg font-medium whitespace-nowrap text-ellipsis">
              {collection?.name}
            </span>
          </div>
          <Info collection={collection} />
          <RequestsNotLoaded collection={collection} />
        </div>
        <div className="dragbar-wrapper" data-testid="collection-overview-dragbar" {...dragbarProps}>
          <div className="dragbar-handle" />
        </div>
        <div className="overflow-hidden pl-2" style={{ flex: '3 1 0%', minWidth: 0 }}>
          <Docs collection={collection} />
        </div>
      </div>
    </StyledWrapper>
  );
};

export default Overview;
