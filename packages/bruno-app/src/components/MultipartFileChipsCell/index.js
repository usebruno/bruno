import React, { useLayoutEffect, useRef, useState } from 'react';
import { IconUpload, IconX, IconFile, IconChevronDown } from '@tabler/icons';
import Chip from 'ui/Chip';
import Popover from 'ui/Popover';
import Tooltip from 'ui/Tooltip';
import path, { normalizePath } from 'utils/common/path';
import Wrapper, { OverflowList } from './StyledWrapper';

const basename = (filePath) => (filePath ? path.basename(normalizePath(String(filePath))) : '');

const FileChip = ({ filePath, editMode, onRemove }) => {
  const [overRemove, setOverRemove] = useState(false);

  return (
    <Tooltip
      content={overRemove ? 'Remove file' : filePath}
      place={overRemove ? 'bottom-end' : 'bottom-start'}
      maxWidth="320px"
      delayShow={overRemove ? 200 : 1000}
      className="file-chip"
    >
      <Chip
        size="sm"
        className="flex-1"
        title=""
        leftSection={<IconFile size={12} stroke={1.5} />}
        onRemove={editMode
          ? (e) => {
              e.stopPropagation();
              onRemove(filePath);
            }
          : undefined}
        removeButtonProps={{
          onMouseEnter: () => setOverRemove(true),
          onMouseLeave: () => setOverRemove(false)
        }}
        data-testid="multipart-file-chip"
      >
        {basename(filePath)}
      </Chip>
    </Tooltip>
  );
};

const OverflowRow = ({ filePath, editMode, onRemove }) => {
  const [overRemove, setOverRemove] = useState(false);

  return (
    <Tooltip
      content={overRemove ? 'Remove file' : filePath}
      place={overRemove ? 'bottom-end' : 'bottom-start'}
      maxWidth="320px"
      delayShow={overRemove ? 200 : 1000}
      className="overflow-row"
      data-testid="multipart-file-overflow-row"
    >
      <IconFile size={14} stroke={1.5} className="overflow-row-icon" />
      <span className="overflow-row-name">{basename(filePath)}</span>
      {editMode && (
        <button
          type="button"
          data-testid="multipart-file-overflow-remove"
          className="overflow-row-remove"
          onMouseEnter={() => setOverRemove(true)}
          onMouseLeave={() => setOverRemove(false)}
          onClick={(e) => {
            e.stopPropagation();
            onRemove(filePath);
          }}
        >
          <IconX size={13} stroke={1.5} />
        </button>
      )}
    </Tooltip>
  );
};

// Keep in sync with the corresponding CSS values in StyledWrapper.js:
//   MIN_CHIP_W  ↔ .file-chip { min-width: 75px }
//   CHIP_GAP    ↔ .file-chips-row { gap: 4px }
const MIN_CHIP_W = 75;
const CHIP_GAP = 4;
const UPLOAD_RESERVE = 28;
const MORE_CHIP_RESERVE = 60;

const MultipartFileChipsCell = ({ files, onRemove, onAdd, editMode = true }) => {
  const containerRef = useRef(null);
  const [visibleCount, setVisibleCount] = useState(files.length);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // Measure the td (column-width, stable) rather than the content-sized cell,
    // which would feed back on visibleCount.
    const td = container.closest('td') || container.parentElement;
    if (!td) return;

    const compute = () => {
      const tdStyle = window.getComputedStyle(td);
      const padX = parseFloat(tdStyle.paddingLeft) + parseFloat(tdStyle.paddingRight);
      const total = td.clientWidth - padX;
      if (files.length === 0) {
        setVisibleCount(0);
        return;
      }

      const allAtMin = files.length * MIN_CHIP_W + Math.max(0, files.length - 1) * CHIP_GAP;
      if (allAtMin + UPLOAD_RESERVE <= total) {
        setVisibleCount(files.length);
        return;
      }

      const available = total - UPLOAD_RESERVE - MORE_CHIP_RESERVE;
      const n = Math.max(0, Math.floor((available + CHIP_GAP) / (MIN_CHIP_W + CHIP_GAP)));
      setVisibleCount(n);
    };

    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(td);
    return () => ro.disconnect();
  }, [files]);

  const visible = files.slice(0, visibleCount);
  const overflow = files.slice(visibleCount);
  const collapsed = visibleCount === 0 && files.length > 0;

  const renderChip = (filePath, idx) => (
    <FileChip
      key={`${filePath}-${idx}`}
      filePath={filePath}
      editMode={editMode}
      onRemove={onRemove}
    />
  );

  const renderOverflowList = (list) => (
    <OverflowList>
      {list.map((p, i) => (
        <OverflowRow
          key={`o-${p}-${i}`}
          filePath={p}
          editMode={editMode}
          onRemove={onRemove}
        />
      ))}
    </OverflowList>
  );

  return (
    <Wrapper className="file-value-cell" ref={containerRef}>
      {collapsed ? (
        <>
          <Popover
            placement="bottom-start"
            appendTo={() => document.body}
            onMount={() => setSummaryOpen(true)}
            onHidden={() => setSummaryOpen(false)}
            icon={(
              <Chip
                size="sm"
                leftSection={<IconFile size={12} stroke={1.5} />}
                rightSection={<IconChevronDown size={12} stroke={1.5} />}
                onClick={(e) => e.stopPropagation()}
                data-testid="multipart-file-summary"
              >
                {`${files.length} file${files.length > 1 ? 's' : ''}`}
              </Chip>
            )}
          >
            {summaryOpen ? renderOverflowList(files) : null}
          </Popover>

        </>
      ) : (
        <>
          <div className="file-chips-row">
            {visible.map((p, i) => renderChip(p, i))}
          </div>
          {overflow.length > 0 && (
            <Popover
              placement="bottom-end"
              appendTo={() => document.body}
              onMount={() => setMoreOpen(true)}
              onHidden={() => setMoreOpen(false)}
              icon={(
                <Chip
                  variant="ghost"
                  size="sm"
                  className="flex-shrink-0"
                  title={`${overflow.length} more file${overflow.length > 1 ? 's' : ''}`}
                  onClick={(e) => e.stopPropagation()}
                  data-testid="multipart-file-more"
                >
                  {`+${overflow.length} more`}
                </Chip>
              )}
            >
              {moreOpen ? renderOverflowList(overflow) : null}
            </Popover>
          )}
        </>
      )}
      {editMode && (
        <button
          type="button"
          data-testid="multipart-file-upload"
          className="upload-btn ml-1"
          onClick={onAdd}
          title="Add files"
        >
          <IconUpload size={16} />
        </button>
      )}
    </Wrapper>
  );
};

export default MultipartFileChipsCell;
