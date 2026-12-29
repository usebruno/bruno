import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import get from 'lodash/get';
import { HttpVersionMode } from '@usebruno/common';
import { IconChevronDown } from '@tabler/icons';
import { updateCollectionHttpVersion } from 'providers/ReduxStore/slices/collections';
import { saveCollectionSettings } from 'providers/ReduxStore/slices/collections/actions';
import Button from 'ui/Button';
import MenuDropdown from 'ui/MenuDropdown';
import StatusBadge from 'ui/StatusBadge';
import FormField from 'ui/patterns/FormField';
import FieldList from 'ui/patterns/FieldList';
import SettingsHeader from '../SettingsHeader';
import StyledWrapper from './StyledWrapper';

// Display labels for the concrete HTTP versions (Inherit shows the resolved value).
const HTTP_VERSION_LABELS = {
  auto: 'Auto',
  [HttpVersionMode.Http1]: 'HTTP/1.1',
  [HttpVersionMode.Http2]: 'HTTP/2'
};

const GraphqlSettings = ({ collection }) => {
  const dispatch = useDispatch();
  const brunoConfigPath = collection.draft?.brunoConfig ? 'draft.brunoConfig' : 'brunoConfig';

  // 'inherit' means no graphql override is saved: graphql requests use the app preference.
  const currentGraphqlVersion = get(collection, `${brunoConfigPath}.requestSettings.graphql.httpVersion`, 'inherit');
  const appHttpVersion = useSelector((state) => get(state.app.preferences, 'request.httpVersion', HttpVersionMode.Http1));

  const handleHttpVersionChange = (value) => {
    dispatch(updateCollectionHttpVersion({ collectionUid: collection.uid, httpVersion: value, requestType: 'graphql' }));
  };

  const httpVersionItems = [
    {
      id: 'inherit',
      label: `Inherit (${HTTP_VERSION_LABELS[appHttpVersion] || appHttpVersion})`,
      onClick: () => handleHttpVersionChange('inherit')
    },
    { id: 'auto', label: HTTP_VERSION_LABELS.auto, onClick: () => handleHttpVersionChange('auto') },
    { id: HttpVersionMode.Http1, label: HTTP_VERSION_LABELS[HttpVersionMode.Http1], onClick: () => handleHttpVersionChange(HttpVersionMode.Http1) },
    { id: HttpVersionMode.Http2, label: HTTP_VERSION_LABELS[HttpVersionMode.Http2], onClick: () => handleHttpVersionChange(HttpVersionMode.Http2) }
  ];
  const currentLabel = httpVersionItems.find((option) => option.id === currentGraphqlVersion)?.label || httpVersionItems[0].label;

  const handleSave = () => dispatch(saveCollectionSettings(collection.uid));

  return (
    <StyledWrapper className="h-full w-full">
      <FieldList className="graphql-settings bruno-form">
        <SettingsHeader title="GraphQL Settings" description="Configure GraphQL options for this collection." />
        <FormField
          label={(
            <span className="inline-flex items-center gap-2">
              HTTP Version
              <StatusBadge status="info" size="xs">Beta</StatusBadge>
            </span>
          )}
          labelId="collection-graphql-http-version-label"
          description="Choose the HTTP version for GraphQL requests in this collection. Select Inherit to use the app default."
          descriptionId="collection-graphql-http-version-description"
        >
          <div className="graphql-version-dropdown">
            <MenuDropdown
              items={httpVersionItems}
              selectedItemId={currentGraphqlVersion}
              placement="bottom-start"
              appendTo={() => document.body}
              popperOptions={{ strategy: 'fixed' }}
              sameWidth
            >
              <button
                type="button"
                id="collection-graphql-http-version-trigger"
                className="graphql-version-trigger"
                aria-labelledby="collection-graphql-http-version-label collection-graphql-http-version-trigger"
                aria-describedby="collection-graphql-http-version-description"
                data-testid="collection-graphql-http-version"
              >
                <span>{currentLabel}</span>
                <IconChevronDown className="caret" size={14} strokeWidth={2} />
              </button>
            </MenuDropdown>
          </div>
        </FormField>
        <Button type="button" size="base" className="self-start mt-2" data-testid="collection-graphql-save-btn" onClick={handleSave}>
          Save
        </Button>
      </FieldList>
    </StyledWrapper>
  );
};

export default GraphqlSettings;
