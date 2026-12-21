/**
 * Request an in-window PNG capture from the main process (Electron only).
 * @param {{ x: number, y: number, width: number, height: number }} rect CSS px, viewport-relative
 * @returns {Promise<string>} base64-encoded PNG
 */
export async function captureRequestScreenshot(rect) {
  const { ipcRenderer } = window;
  if (!ipcRenderer?.invoke) {
    throw new Error('Screenshot capture is only available in the desktop app');
  }

  const { x, y, width, height } = rect;
  const result = await ipcRenderer.invoke('renderer:capture-request-screenshot', {
    x,
    y,
    w: width,
    h: height
  });

  if (typeof result === 'string') {
    return result;
  }
  if (result?.data) {
    return result.data;
  }
  throw new Error('Screenshot capture returned no image data');
}

export function base64ToBlob(base64, mimeType = 'image/png') {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
