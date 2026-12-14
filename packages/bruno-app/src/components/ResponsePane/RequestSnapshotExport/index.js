import React, { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { IconCamera } from '@tabler/icons';
import classnames from 'classnames';
import { toBlob } from 'html-to-image';
import { saveAs } from 'file-saver';
import ActionIcon from 'ui/ActionIcon/index';
import useKeybinding from 'hooks/useKeybinding';
import useKeybindingDisplayText from 'hooks/useKeybindingDisplayText';
import StyledWrapper from './StyledWrapper';
import SnapshotCard from './SnapshotCard';
import { buildRequestSnapshot, buildSnapshotFilename } from './snapshot';

const blobToBase64 = async (blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

const waitForPaint = () => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
});

const RequestSnapshotExport = forwardRef(({ item }, ref) => {
  const [snapshot, setSnapshot] = useState(null);
  const [exporting, setExporting] = useState(false);
  const elementRef = useRef(null);
  const cardRef = useRef(null);
  const getKeybindingDisplayText = useKeybindingDisplayText();
  const shortcutText = getKeybindingDisplayText('exportRequestSnapshot');

  const hasResponse = !!item?.response && !item.response?.stream?.running;
  const isDisabled = !hasResponse || exporting;

  useImperativeHandle(ref, () => ({
    click: () => elementRef.current?.click(),
    isDisabled
  }), [isDisabled]);

  const exportSnapshot = useCallback(async () => {
    if (!hasResponse || exporting) {
      return;
    }

    try {
      const snapshotModel = buildRequestSnapshot(item);
      const filename = buildSnapshotFilename(snapshotModel, new Date());

      setExporting(true);
      setSnapshot(snapshotModel);

      await waitForPaint();
      if (!cardRef.current) {
        throw new Error('Snapshot card did not render');
      }

      const blob = await toBlob(cardRef.current, {
        pixelRatio: 2,
        skipFonts: true,
        width: cardRef.current.scrollWidth,
        height: cardRef.current.scrollHeight
      });
      if (!blob) {
        throw new Error('Snapshot capture returned no image');
      }

      let clipboardOk = false;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        clipboardOk = true;
      } catch (error) {
        clipboardOk = false;
      }

      let fileOk = false;
      try {
        const { ipcRenderer } = window;
        if (ipcRenderer?.invoke) {
          const data = await blobToBase64(blob);
          await ipcRenderer.invoke('renderer:save-request-snapshot', { filename, data });
        } else {
          saveAs(blob, filename);
        }
        fileOk = true;
      } catch (error) {
        try {
          saveAs(blob, filename);
          fileOk = true;
        } catch (fallbackError) {
          fileOk = false;
        }
      }

      if (clipboardOk && fileOk) {
        toast.success('Request snapshot copied to clipboard and saved to Downloads');
      } else if (clipboardOk) {
        toast.success('Request snapshot copied to clipboard');
      } else if (fileOk) {
        toast.success('Request snapshot saved to Downloads');
      } else {
        toast.error('Failed to export request snapshot');
      }

      if (snapshotModel.hasSensitiveValues) {
        toast('Request snapshot may contain sensitive values — check it before sharing', { duration: 6000 });
      }
    } catch (error) {
      console.error('Failed to export request snapshot', error);
      toast.error('Failed to export request snapshot');
    } finally {
      setSnapshot(null);
      setExporting(false);
    }
  }, [item, hasResponse, exporting]);

  useKeybinding('exportRequestSnapshot', () => {
    exportSnapshot();
    return false;
  }, { enabled: hasResponse });

  return (
    <>
      <div
        ref={elementRef}
        onClick={exportSnapshot}
        title={shortcutText ? `Export request snapshot (${shortcutText})` : 'Export request snapshot'}
        aria-disabled={isDisabled}
        className={classnames({
          'opacity-50 cursor-not-allowed': isDisabled
        })}
        data-testid="response-snapshot-btn"
      >
        <StyledWrapper className="flex items-center">
          <ActionIcon className="p-1" disabled={isDisabled}>
            <IconCamera size={16} strokeWidth={2} />
          </ActionIcon>
        </StyledWrapper>
      </div>
      {/* Portal to body at zIndex -1: escapes the overflow-hidden actions row (which
          would collapse the card to 0x0) while staying behind the opaque app root.
          Offscreen left:-10000px must not be used — the rasterized clone inherits
          it and lands outside the capture viewport. */}
      {snapshot ? createPortal(
        <div
          ref={cardRef}
          style={{ position: 'fixed', left: 0, top: 0, zIndex: -1, pointerEvents: 'none' }}
          aria-hidden="true"
        >
          <SnapshotCard snapshot={snapshot} />
        </div>,
        document.body
      ) : null}
    </>
  );
});

RequestSnapshotExport.displayName = 'RequestSnapshotExport';

export default RequestSnapshotExport;
