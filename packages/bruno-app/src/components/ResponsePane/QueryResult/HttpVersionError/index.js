import React from 'react';
import { useDispatch } from 'react-redux';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { updateActivePreferencesTab } from 'providers/ReduxStore/slices/app';
import { updateSettingsSelectedTab, updateSettingsSection } from 'providers/ReduxStore/slices/collections';
import Button from 'ui/Button';
import StyledWrapper from './StyledWrapper';

// Shown when a request sent over HTTP/2 failed because the server does not support it.
// `source` comes from the request: 'collection' (its HTTP / GraphQL setting) or 'app' (the preference).
const HttpVersionError = ({ item, collection, error, source }) => {
  const dispatch = useDispatch();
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
        <div className="http-version-error-message">{error}</div>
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
