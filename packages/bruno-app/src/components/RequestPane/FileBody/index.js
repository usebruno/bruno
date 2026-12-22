import React, { useRef } from 'react';
import { get, cloneDeep } from 'lodash';
import { IconTrash } from '@tabler/icons';
import { useDispatch } from 'react-redux';
import { useTheme } from 'providers/Theme';
import { addFile as _addFile, updateFile, deleteFile } from 'providers/ReduxStore/slices/collections/index';
import { sendRequest, saveRequest } from 'providers/ReduxStore/slices/collections/actions';
import StyledWrapper from './StyledWrapper';
import FilePickerEditor from 'components/FilePickerEditor/index';
import SingleLineEditor from 'components/SingleLineEditor/index';
import MultiLineEditor from 'components/MultiLineEditor';
import { AUTOCOMPLETE_TRIGGER } from 'utils/common/constants';
import { usePersistedState } from 'hooks/usePersistedState';
import { useTrackScroll } from 'hooks/useTrackScroll';

const FileBody = ({ item, collection }) => {
  const dispatch = useDispatch();
  const { storedTheme } = useTheme();
  const wrapperRef = useRef(null);
  const [scroll, setScroll] = usePersistedState({ key: `request-body-file-scroll-${item.uid}`, default: 0 });
  useTrackScroll({ ref: wrapperRef, selector: '.flex-boundary', onChange: setScroll, initialValue: scroll });
  const params = item.draft ? get(item, 'draft.request.body.file') : get(item, 'request.body.file');

  const addFile = () => {
    dispatch(
      _addFile({
        itemUid: item.uid,
        collectionUid: collection.uid
      })
    );
  };

  const onSave = () => dispatch(saveRequest(item.uid, collection.uid));
  const handleRun = () => dispatch(sendRequest(item, collection.uid));

  const handleParamChange = (e, _param, type) => {
    const param = cloneDeep(_param);
    switch (type) {
      case 'filePath': {
        param.filePath = e.target.filePath;
        param.contentType = '';
        break;
      }
      case 'contentType': {
        param.contentType = e.target.contentType;
        break;
      }
      case 'description': {
        param.description = e.target.description;
        break;
      }
      case 'selected': {
        param.selected = e.target.checked;
        break;
      }
    }
    dispatch(
      updateFile({
        param: param,
        itemUid: item.uid,
        collectionUid: collection.uid
      })
    );
  };

  const handleRemoveParams = (param) => {
    dispatch(
      deleteFile({
        paramUid: param.uid,
        itemUid: item.uid,
        collectionUid: collection.uid
      })
    );
  };

  return (
    <StyledWrapper className="w-full" data-testid="file-body-table" ref={wrapperRef}>
      <table>
        <thead>
          <tr>
            <td>
              <div title="File" className="flex items-center justify-start">File</div>
            </td>
            <td>
              <div title="Content-Type" className="flex items-center justify-start">Content-Type</div>
            </td>
            <td>
              <div title="Selected" className="flex items-center justify-start min-w-0">
                <span className="truncate">Selected</span>
              </div>
            </td>
            <td>
              <div title="Description" className="flex items-center justify-start">Description</div>
            </td>
            <td></td>
          </tr>
        </thead>
        <tbody>
          {params && params.length
            ? params.map((param) => {
                return (
                  <tr key={param.uid}>
                    <td>
                      <FilePickerEditor
                        isSingleFilePicker={true}
                        value={param.filePath}
                        onChange={(path) =>
                          handleParamChange(
                            {
                              target: {
                                filePath: path
                              }
                            },
                            param,
                            'filePath'
                          )}
                        collection={collection}
                        displayMode="labelAndIcon"
                      />
                    </td>
                    <td data-testid="column-content-type">
                      <SingleLineEditor
                        className="flex items-center justify-center"
                        onSave={onSave}
                        theme={storedTheme}
                        placeholder="Auto"
                        value={param.contentType}
                        onChange={(newValue) =>
                          handleParamChange(
                            {
                              target: {
                                contentType: newValue
                              }
                            },
                            param,
                            'contentType'
                          )}
                        onRun={handleRun}
                        collection={collection}
                        variableAutocomplete={AUTOCOMPLETE_TRIGGER.DOUBLE_BRACE}
                      />
                    </td>
                    <td>
                      <div className="flex items-center justify-center">
                        <input
                          key={param.uid}
                          type="radio"
                          name="selected"
                          checked={!!param.selected}
                          tabIndex="-1"
                          className="mr-1 mousetrap"
                          onChange={(e) => handleParamChange(e, param, 'selected')}
                        />
                      </div>
                    </td>
                    <td data-testid="column-description">
                      <MultiLineEditor
                        value={param.description || ''}
                        theme={storedTheme}
                        onSave={onSave}
                        onChange={(newValue) =>
                          handleParamChange(
                            {
                              target: {
                                description: newValue
                              }
                            },
                            param,
                            'description'
                          )}
                        onRun={handleRun}
                        collection={collection}
                        item={item}
                        placeholder={!param.filePath && !param.description ? 'Description' : ''}
                        variableAutocomplete={AUTOCOMPLETE_TRIGGER.DOUBLE_BRACE}
                      />
                    </td>
                    <td>
                      <div className="flex items-center justify-center">
                        <button tabIndex="-1" onClick={() => handleRemoveParams(param)}>
                          <IconTrash strokeWidth={1.5} size={20} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            : null}
        </tbody>
      </table>
      <div>
        <button className="btn-add-param text-link pr-2 pt-3 select-none" onClick={addFile}>
          + Add File
        </button>
      </div>
    </StyledWrapper>
  );
};
export default FileBody;
