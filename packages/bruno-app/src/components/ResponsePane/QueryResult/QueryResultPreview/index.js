import { MAX_INLINE_RESPONSE_SIZE_BYTES, MAX_RESPONSE_PREVIEW_CHARACTERS } from '../responseLimits';
import React, { useMemo, useState, useRef } from 'react';
import CodeEditor from 'components/CodeEditor/index';
import { get } from 'lodash';
import { useDispatch, useSelector } from 'react-redux';
import { sendRequest, saveRequest } from 'providers/ReduxStore/slices/collections/actions';
import { usePersistedState } from 'hooks/usePersistedState';
import { Document, Page } from 'react-pdf';
import 'pdfjs-dist/build/pdf.worker';
import 'react-pdf/dist/esm/Page/AnnotationLayer.css';
import 'react-pdf/dist/esm/Page/TextLayer.css';
import { GlobalWorkerOptions } from 'pdfjs-dist/build/pdf';
GlobalWorkerOptions.workerSrc = 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
import XmlPreview from './XmlPreview/index';
import TextPreview from './TextPreview';
import HtmlPreview from './HtmlPreview';
import VideoPreview from './VideoPreview';
import JsonPreview from './JsonPreview';
import { resolveLinkClickHandler } from 'utils/codemirror/linkClickHandler';
import { formatHexView } from 'utils/common';

const getCompleteUtf8ByteLength = (buffer) => {
  let sequenceStart = buffer.length - 1;

  while (sequenceStart >= 0 && (buffer[sequenceStart] & 0xc0) === 0x80) {
    sequenceStart -= 1;
  }

  if (sequenceStart < 0) {
    return buffer.length;
  }

  const leadingByte = buffer[sequenceStart];
  let sequenceLength = 1;

  if (leadingByte >= 0xc2 && leadingByte <= 0xdf) {
    sequenceLength = 2;
  } else if (leadingByte >= 0xe0 && leadingByte <= 0xef) {
    sequenceLength = 3;
  } else if (leadingByte >= 0xf0 && leadingByte <= 0xf4) {
    sequenceLength = 4;
  }

  if (sequenceLength > 1 && buffer.length - sequenceStart < sequenceLength) {
    return sequenceStart;
  }

  return buffer.length;
};

const decodeBase64Prefix = (dataBuffer, maxCharacters) => {
  if (typeof dataBuffer !== 'string' || !dataBuffer) {
    return '';
  }

  const maxBytes = maxCharacters;
  const base64Prefix = dataBuffer.slice(0, Math.ceil(maxBytes / 3) * 4);
  const decodedBuffer = Buffer.from(base64Prefix, 'base64').subarray(0, maxBytes);
  const completeByteLength = getCompleteUtf8ByteLength(decodedBuffer);

  return decodedBuffer.subarray(0, completeByteLength).toString('utf8').slice(0, maxCharacters);
};

const getBoundedBinaryEditorData = (selectedFormat, dataBuffer) => {
  if (typeof dataBuffer !== 'string' || !dataBuffer) {
    return '';
  }

  if (selectedFormat === 'base64') {
    return dataBuffer.slice(0, MAX_RESPONSE_PREVIEW_CHARACTERS);
  }

  if (selectedFormat === 'hex') {
    const maxBytes = Math.floor(MAX_RESPONSE_PREVIEW_CHARACTERS / 76) * 16;
    const base64Prefix = dataBuffer.slice(0, Math.ceil(maxBytes / 3) * 4);
    const buffer = Buffer.from(base64Prefix, 'base64').subarray(0, maxBytes);

    return formatHexView(buffer);
  }

  return '';
};

const QueryResultPreview = ({
  selectedTab,
  data,
  dataBuffer,
  formattedData,
  selectedFormat,
  item,
  contentType,
  collection,
  codeMirrorMode,
  previewMode,
  disableRunEventListener,
  displayedTheme,
  docKey,
  responseSize
}) => {
  const preferences = useSelector((state) => state.app.preferences);
  const dispatch = useDispatch();
  const editorRef = useRef(null);
  const [responseScroll, setResponseScroll] = usePersistedState({ key: `response-body-scroll-${item.uid}`, default: 0 });

  const [numPages, setNumPages] = useState(null);
  function onDocumentLoadSuccess({ numPages }) {
    setNumPages(numPages);
  }

  const onRun = () => {
    if (disableRunEventListener) {
      return;
    }

    dispatch(sendRequest(item, collection.uid));
  };

  const onSave = () => dispatch(saveRequest(item.uid, collection.uid));

  // Same type as the request this response belongs to (HTTP -> HTTP, GraphQL -> GraphQL).
  const handleResponseLinkClick = useMemo(
    () => resolveLinkClickHandler(item, collection),
    [item, collection]
  );

  const isBinaryPreview = ['preview-image', 'preview-pdf', 'preview-audio', 'preview-video'].includes(previewMode);

  if (responseSize > MAX_INLINE_RESPONSE_SIZE_BYTES && !isBinaryPreview) {
    const previewData = selectedFormat === 'raw'
      ? decodeBase64Prefix(dataBuffer, MAX_RESPONSE_PREVIEW_CHARACTERS)
      : data;

    return (
      <div className="h-full flex flex-col">
        <div className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300" role="status">
          Inline rendering is limited for responses larger than 1 MB to keep Bruno responsive.
        </div>
        <div className="flex-1 min-h-0">
          <TextPreview
            data={previewData}
            maxCharacters={MAX_RESPONSE_PREVIEW_CHARACTERS}
            forceTruncated={responseSize > MAX_RESPONSE_PREVIEW_CHARACTERS}
            onLinkClick={handleResponseLinkClick}
          />
        </div>
      </div>
    );
  }
  if (selectedTab === 'editor') {
    const isBoundedBinaryEditor = responseSize > MAX_INLINE_RESPONSE_SIZE_BYTES && isBinaryPreview;
    const editorData = isBoundedBinaryEditor
      ? getBoundedBinaryEditorData(selectedFormat, dataBuffer)
      : formattedData;

    const codeEditor = (
      <CodeEditor
        ref={editorRef}
        collection={collection}
        docKey={docKey || 'response:editor'}
        font={get(preferences, 'font.codeFont', 'default')}
        fontSize={get(preferences, 'font.codeFontSize')}
        theme={displayedTheme}
        onRun={onRun}
        onSave={onSave}
        value={editorData}
        mode={codeMirrorMode}
        initialScroll={responseScroll}
        onScroll={setResponseScroll}
        onLinkClick={handleResponseLinkClick}
        readOnly
      />
    );

    if (!isBoundedBinaryEditor) {
      return codeEditor;
    }

    return (
      <div className="h-full flex flex-col">
        <div className="flex-1 min-h-0">
          {codeEditor}
        </div>
        <div className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300" role="status">
          Editor content is limited to the first {MAX_RESPONSE_PREVIEW_CHARACTERS.toLocaleString()} characters to keep Bruno responsive. The original response is unchanged.
        </div>
      </div>
    );
  }

  switch (previewMode) {
    case 'preview-web': {
      const baseUrl = item.requestSent?.url || '';
      return <HtmlPreview data={data} baseUrl={baseUrl} responseSize={responseSize} />;
    }
    case 'preview-image': {
      return <img src={`data:${contentType.replace(/\;(.*)/, '')};base64,${dataBuffer}`} />;
    }
    case 'preview-pdf': {
      return (
        <div className="preview-pdf" style={{ height: '100%', overflow: 'auto', maxHeight: 'calc(100vh - 220px)' }}>
          <Document file={`data:application/pdf;base64,${dataBuffer}`} onLoadSuccess={onDocumentLoadSuccess}>
            {Array.from(new Array(numPages), (el, index) => (
              <Page key={`page_${index + 1}`} pageNumber={index + 1} renderAnnotationLayer={false} />
            ))}
          </Document>
        </div>
      );
    }
    case 'preview-audio': {
      return (
        <audio controls src={`data:${contentType.replace(/\;(.*)/, '')};base64,${dataBuffer}`} className="mx-auto" />
      );
    }
    case 'preview-video': {
      return <VideoPreview contentType={contentType} dataBuffer={dataBuffer} />;
    }
    case 'preview-json': {
      return <JsonPreview data={data} displayedTheme={displayedTheme} onLinkClick={handleResponseLinkClick} />;
    }

    case 'preview-text': {
      return <TextPreview data={data} onLinkClick={handleResponseLinkClick} />;
    }

    case 'preview-xml': {
      return <XmlPreview data={data} onLinkClick={handleResponseLinkClick} />;
    }

    default:
      return (
        <div className="p-4 flex flex-col items-center justify-center h-full text-center">
          <div className="text-lg font-semibold text-gray-700 dark:text-gray-200 mb-2">
            No Preview Available
          </div>
          <div className="text-sm text-gray-500 dark:text-gray-400">
            Sorry, no preview is available for this content type.
          </div>
        </div>
      );
  }
};

export default QueryResultPreview;
