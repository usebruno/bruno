import { useTheme } from 'providers/Theme';
import { formatSize } from 'utils/common';
import BodyBlock from '../Common/Body/index';
import Headers from '../Common/Headers/index';
import { getBadgeStatus } from '../Common/Status/getBadgeStatus';

const safeStringifyJSONIfNotString = (obj) => {
  if (obj === null || obj === undefined) return '';
  if (typeof obj === 'string') return obj;
  try {
    return JSON.stringify(obj);
  } catch (e) {
    return '[Unserializable Object]';
  }
};

const ResponseMeta = ({ code, statusText, duration, size }) => {
  const { theme } = useTheme();
  const sizeLabel = typeof size === 'number' ? formatSize(size) : null;
  const statusColor = theme.status[getBadgeStatus(code)]?.text ?? theme.colors.text.muted;
  const hasCode = code != null;
  const hasAny = hasCode || statusText || (typeof duration === 'number') || sizeLabel;
  if (!hasAny) return null;
  return (
    <div className="tl-response-meta">
      {(hasCode || statusText) && (
        <span className="tl-response-meta-status" style={{ color: statusColor }}>
          {code} {statusText || ''}
        </span>
      )}
      {typeof duration === 'number' && (
        <span className="tl-response-meta-item">{Math.round(duration)}ms</span>
      )}
      {sizeLabel && <span className="tl-response-meta-item">{sizeLabel}</span>}
    </div>
  );
};

const Response = ({ collection, response, item }) => {
  let { status, statusCode, statusText, dataBuffer, headers, data, error, duration, size } = response || {};
  if (!dataBuffer) {
    dataBuffer = Buffer.from(safeStringifyJSONIfNotString(data))?.toString('base64');
  }

  return (
    <>
      <ResponseMeta
        code={statusCode ?? status}
        statusText={statusText}
        duration={duration}
        size={size}
      />
      <Headers headers={headers} variant="response" />
      <BodyBlock
        collection={collection}
        data={data}
        dataBuffer={dataBuffer}
        error={error}
        headers={headers}
        item={{ ...item, response: { ...response, dataBuffer, status: statusCode ?? status } }}
        type="response"
        isBodyHeldBack={Boolean(response?.isBodyHeldBack)}
      />
    </>
  );
};

export default Response;
