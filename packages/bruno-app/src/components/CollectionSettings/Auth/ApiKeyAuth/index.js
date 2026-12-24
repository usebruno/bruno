import React, { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import get from 'lodash/get';
import { IconCaretDown } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';
import { useTheme } from 'providers/Theme';
import SingleLineEditor from 'components/SingleLineEditor';
import SensitiveFieldWarning from 'components/SensitiveFieldWarning';
import { updateCollectionAuth } from 'providers/ReduxStore/slices/collections';
import { saveCollectionSettings } from 'providers/ReduxStore/slices/collections/actions';
import StyledWrapper from './StyledWrapper';
import { humanizeRequestAPIKeyPlacement } from 'utils/collections';

const ApiKeyAuth = ({ collection }) => {
  const dispatch = useDispatch();
  const { storedTheme } = useTheme();

  const apikeyAuth = collection.draft?.root ? get(collection, 'draft.root.request.auth.apikey', {}) : get(collection, 'root.request.auth.apikey', {});

  const handleSave = () => dispatch(saveCollectionSettings(collection.uid));

  const handleAuthChange = (property, value) => {
    dispatch(
      updateCollectionAuth({
        mode: 'apikey',
        collectionUid: collection.uid,
        content: {
          ...apikeyAuth,
          [property]: value
        }
      })
    );
  };

  useEffect(() => {
    !apikeyAuth?.placement
    && dispatch(
      updateCollectionAuth({
        mode: 'apikey',
        collectionUid: collection.uid,
        content: {
          placement: 'header'
        }
      })
    );
  }, [apikeyAuth]);

  const placementItems = [
    { id: 'header', label: 'Header', onClick: () => handleAuthChange('placement', 'header') },
    { id: 'queryparams', label: 'Query Params', onClick: () => handleAuthChange('placement', 'queryparams') }
  ];

  return (
    <StyledWrapper className="mt-2 w-full">
      <label className="block mb-1">Key</label>
      <div className="single-line-editor-wrapper mb-3">
        <SingleLineEditor
          value={apikeyAuth.key || ''}
          theme={storedTheme}
          onSave={handleSave}
          onChange={(val) => handleAuthChange('key', val)}
          collection={collection}
          isCompact
        />
      </div>

      <label className="block mb-1">Value</label>
      <div className="single-line-editor-wrapper mb-3 flex items-center">
        <SingleLineEditor
          value={apikeyAuth.value || ''}
          theme={storedTheme}
          onSave={handleSave}
          onChange={(val) => handleAuthChange('value', val)}
          collection={collection}
          isSecret={true}
          isCompact
        />
        <SensitiveFieldWarning fieldName="apikey-value" secretName="value" value={apikeyAuth.value} collection={collection} onReplaceValue={(val) => handleAuthChange('value', val)} />
      </div>

      <label className="block mb-1">Add To</label>
      <div data-testid="auth-placement-selector" className="inline-flex items-center cursor-pointer auth-placement-selector w-fit">
        <MenuDropdown
          items={placementItems}
          selectedItemId={apikeyAuth?.placement}
          placement="bottom-end"
          data-testid="auth-placement"
        >
          <div data-testid="auth-placement-label" className="flex items-center justify-end auth-type-label select-none">
            {humanizeRequestAPIKeyPlacement(apikeyAuth?.placement)}
            <IconCaretDown className="caret ml-1 mr-1" size={14} strokeWidth={2} />
          </div>
        </MenuDropdown>
      </div>
    </StyledWrapper>
  );
};

export default ApiKeyAuth;
