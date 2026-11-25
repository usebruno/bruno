import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { savePreferences } from 'providers/ReduxStore/slices/app';

const PREFERENCE_KEY = 'content-length-with-transfer-encoding';

const MODES = [
  {
    value: 'strict',
    label: 'Strict (default)',
    description: 'Reject the response with a parse error, as Node does.'
  },
  {
    value: 'insecure-parser',
    label: 'insecureHTTPParser',
    description: 'Node\'s public lenient parser. Reads the response, but also accepts other malformed responses.'
  },
  {
    value: 'narrow-flag',
    label: 'Narrow flag',
    description: 'Turns on only this leniency in Node\'s parser (kLenientChunkedLength). Relies on a Node internal.'
  },
  {
    value: 'rewrite',
    label: 'Rewrite',
    description: 'Removes Content-Length before Node parses the response, then puts it back in the shown headers.'
  }
];

const ContentLengthWithTransferEncoding = () => {
  const dispatch = useDispatch();
  const preferences = useSelector((state) => state.app.preferences);
  const storedMode = preferences?.beta?.[PREFERENCE_KEY];
  const selectedMode = MODES.some((mode) => mode.value === storedMode) ? storedMode : 'strict';

  const handleChange = (value) => {
    dispatch(
      savePreferences({
        ...preferences,
        beta: {
          ...preferences.beta,
          [PREFERENCE_KEY]: value
        }
      })
    ).catch(() => toast.error('Failed to update beta preferences'));
  };

  return (
    <div className="beta-feature-item" data-testid="content-length-with-transfer-encoding-setting">
      <div className="beta-feature-header">
        <span className="beta-feature-title select-none font-medium">Responses with both Content-Length and Transfer-Encoding</span>
      </div>
      <div className="beta-feature-description text-xs text-gray-500 dark:text-gray-400">
        How the app reads a response that has both headers. Applies to requests sent from a request tab.
      </div>
      <div className="flex flex-col gap-3 mt-3">
        {MODES.map((mode) => (
          <label key={mode.value} className="flex items-start cursor-pointer" data-testid={`content-length-with-transfer-encoding-${mode.value}`}>
            <input
              type="radio"
              name={PREFERENCE_KEY}
              value={mode.value}
              checked={selectedMode === mode.value}
              onChange={() => handleChange(mode.value)}
              className="mt-1 mr-2 cursor-pointer"
            />
            <span className="flex flex-col">
              <span className="font-medium">{mode.label}</span>
              <span className="text-xs text-gray-500 dark:text-gray-400">{mode.description}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
};

export default ContentLengthWithTransferEncoding;
