import React from 'react';
import { useDispatch } from 'react-redux';
import get from 'lodash/get';
import { HttpVersionMode, isHttpVersionMode } from '@usebruno/common';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { updateActivePreferencesTab } from 'providers/ReduxStore/slices/app';
import { updateSettingsSelectedTab, updateSettingsSection } from 'providers/ReduxStore/slices/collections';
import Button from 'ui/Button';
import StyledWrapper from './StyledWrapper';

// Errors from forced HTTP/2 that mean the server does not support it (or refused it for this request).
const HTTP2_UNSUPPORTED_ERROR_CODES = [
  'ERR_HTTP2_NOT_SUPPORTED',
  'ERR_H2_NOT_NEGOTIATED',
  'ERR_HTTP2_PROTOCOL_ERROR',
  'ERR_HTTP2_HTTP_1_1_REQUIRED'
];

// The HTTP version the request used and where it is set: the collection's HTTP / GraphQL setting,
// else the app preference.
const getRequestHttpVersion = (item, collection, appHttpVersion) => {
  const brunoConfig = collection?.draft?.brunoConfig || collection?.brunoConfig;
  const settingPath = item.type === 'graphql-request' ? 'requestSettings.graphql.httpVersion' : 'requestSettings.http.httpVersion';
  const collectionHttpVersion = get(brunoConfig, settingPath);
  if (isHttpVersionMode(collectionHttpVersion)) return { httpVersion: collectionHttpVersion, source: 'collection' };
  return { httpVersion: isHttpVersionMode(appHttpVersion) ? appHttpVersion : HttpVersionMode.Http1, source: 'app' };
};

// What to show for a failed request, or null when the error is not about the HTTP version.
export const getHttpVersionError = (item, collection, appHttpVersion) => {
  if (!HTTP2_UNSUPPORTED_ERROR_CODES.includes(item?.response?.errorCode)) return null;

  const { httpVersion, source } = getRequestHttpVersion(item, collection, appHttpVersion);
  return httpVersion === HttpVersionMode.Http2 ? { source } : null;
};

const HttpVersionError = ({ item, collection, error, httpVersionError }) => {
  const dispatch = useDispatch();
  const { source } = httpVersionError;
  const isCollection = source === 'collection';

  const openSettings = () => {
    if (isCollection) {
      dispatch(addTab({ uid: collection.uid, collectionUid: collection.uid, type: 'collection-settings' }));
      dispatch(updateSettingsSelectedTab({ collectionUid: collection.uid, tab: 'settings' }));
      dispatch(updateSettingsSection({ collectionUid: collection.uid, section: item.type === 'graphql-request' ? 'graphql' : 'http' }));
      return;
    }
    dispatch(updateActivePreferencesTab({ tab: 'general' }));
    dispatch(addTab({ type: 'preferences', uid: `${collection.uid}-preferences`, collectionUid: collection.uid }));
  };

  return (
    <StyledWrapper className="flex flex-col gap-4" data-testid="http-version-error">
      <div className="flex flex-col gap-2">
        <div className="error">{error}</div>
        <div className="http-version-error-body">
          Change the HTTP version in <strong>{isCollection ? 'collection settings' : 'preferences'}</strong>.
        </div>
      </div>
      <div className="mt-1">
        <Button color="secondary" size="sm" onClick={openSettings} data-testid="http-version-error-open-settings">
          {isCollection ? 'Open collection settings' : 'Open preferences'}
        </Button>
      </div>
    </StyledWrapper>
  );
};

export default HttpVersionError;
