import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import toast from 'react-hot-toast';
import { saveAs } from 'file-saver';
import { IconCamera } from '@tabler/icons';
import classnames from 'classnames';
import CaptureOverlay from './CaptureOverlay';
import ActionIcon from 'ui/ActionIcon/index';
import useKeybinding from 'hooks/useKeybinding';
import useKeybindingDisplayText from 'hooks/useKeybindingDisplayText';
import StyledWrapper from './StyledWrapper';
import { captureRequestScreenshot, base64ToBlob } from '../../../ipc/request-screenshot';
import { buildRequestSnapshot, buildSnapshotFilename } from './snapshot';
import {
  clampRect,
  computeDefaultRect,
  getViewportBounds,
  loadLastRect,
  saveLastRect
} from '../../../utils/rect';

const waitForPaint = () => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
});

const isElectron = () => typeof window.ipcRenderer?.invoke === 'function';

const RequestSnapshotExport = forwardRef(({ item, registerOpen }, ref) => {
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [overlayRects, setOverlayRects] = useState(null);
  const [exporting, setExporting] = useState(false);
  const elementRef = useRef(null);
  const getKeybindingDisplayText = useKeybindingDisplayText();
  const shortcutText = getKeybindingDisplayText('exportRequestSnapshot');

  const hasResponse = !!item?.response && !item.response?.stream?.running;
  const canUseSnapshot = hasResponse && isElectron();
  const isDisabled = !canUseSnapshot || exporting;

  const openOverlay = useCallback(() => {
    const hasResp = !!item?.response && !item.response?.stream?.running;
    if (!hasResp || exporting || !isElectron()) {
      return;
    }
    const bounds = getViewportBounds();
    const defaultRect = computeDefaultRect();
    const stored = loadLastRect();
    const initialRect = stored ? clampRect(stored, bounds) : defaultRect;
    flushSync(() => {
      setOverlayRects({ initialRect, defaultRect });
      setOverlayOpen(true);
    });
  }, [exporting, item]);

  useEffect(() => {
    registerOpen?.(openOverlay);
  }, [openOverlay, registerOpen]);

  const handleClick = useCallback(() => {
    openOverlay();
  }, [openOverlay]);

  useImperativeHandle(ref, () => ({
    click: () => elementRef.current?.click(),
    get isDisabled() {
      const hasResp = !!item?.response && !item.response?.stream?.running;
      return !hasResp || exporting || !isElectron();
    }
  }), [exporting, item]);

  const runExport = useCallback(async (rect) => {
    if (!hasResponse || exporting || !isElectron()) {
      return;
    }

    try {
      setExporting(true);
      const snapshotModel = buildRequestSnapshot(item);
      const filename = buildSnapshotFilename(snapshotModel, new Date());

      await waitForPaint();

      const base64 = await captureRequestScreenshot(rect);
      const blob = base64ToBlob(base64);

      let clipboardOk = false;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        clipboardOk = true;
      } catch {
        clipboardOk = false;
      }

      let fileOk = false;
      try {
        await window.ipcRenderer.invoke('renderer:save-request-snapshot', { filename, data: base64 });
        fileOk = true;
      } catch {
        try {
          saveAs(blob, filename);
          fileOk = true;
        } catch {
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

      saveLastRect(rect);
    } catch (error) {
      console.error('Failed to export request snapshot', error);
      toast.error('Failed to export request snapshot');
    } finally {
      setExporting(false);
    }
  }, [exporting, hasResponse, item]);

  const handleCapture = useCallback(async (rect) => {
    flushSync(() => {
      setOverlayOpen(false);
      setOverlayRects(null);
    });
    await runExport(rect);
  }, [runExport]);

  useKeybinding('exportRequestSnapshot', () => {
    openOverlay();
    return false;
  }, { enabled: canUseSnapshot });

  return (
    <>
      <div
        ref={elementRef}
        onClick={handleClick}
        title={shortcutText ? `Export request snapshot (${shortcutText})` : 'Export request snapshot'}
        aria-disabled={isDisabled}
        className={classnames({
          'opacity-50 cursor-not-allowed': isDisabled
        })}
        data-testid="response-snapshot-btn"
      >
        <StyledWrapper className="flex items-center">
          <ActionIcon className="p-1" component="div" aria-disabled={isDisabled}>
            <IconCamera size={16} strokeWidth={2} />
          </ActionIcon>
        </StyledWrapper>
      </div>

      {overlayOpen && overlayRects ? (
        <CaptureOverlay
          initialRect={overlayRects.initialRect}
          defaultRect={overlayRects.defaultRect}
          onCapture={handleCapture}
          onCancel={() => setOverlayOpen(false)}
        />
      ) : null}
    </>
  );
});

RequestSnapshotExport.displayName = 'RequestSnapshotExport';

export default RequestSnapshotExport;
