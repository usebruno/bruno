import React from 'react';
import Button from 'ui/Button';
import useSettingsNavigation from 'hooks/useSettingsNavigation';
import StyledWrapper from './StyledWrapper';

// Shown when a request sent over HTTP/2 failed because the server does not support it.
// `source` comes from the request: 'collection' (its HTTP / GraphQL setting) or 'app' (the preference).
const HttpVersionError = ({ item, collection, error, source }) => {
  const { openCollectionSettings, openPreferences } = useSettingsNavigation(collection.uid);
  const isCollection = source === 'collection';

  const openSettings = () => {
    if (isCollection) {
      openCollectionSettings(item.type === 'graphql-request' ? 'graphql' : 'http');
      return;
    }
    openPreferences('general');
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
