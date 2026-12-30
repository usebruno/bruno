import React from 'react';
import get from 'lodash/get';
import { useSelector } from 'react-redux';
import { replaceWithVariableValues } from 'utils/sensitive-fields';
import WarningPopover from './WarningPopover';

export const DEFAULT_CALLBACK_URL = 'https://oauth.usebruno.com/callback';

/** True when the callback URL shown in the field resolves to something other than Bruno's default, including an empty field. */
const isCustomCallbackUrl = (callbackUrl, { collection, item }) => {
  const resolvedUrl = replaceWithVariableValues(callbackUrl || '', { collection, item }).trim();
  return resolvedUrl !== DEFAULT_CALLBACK_URL;
};

/**
 * Warning shown inside the Callback URL field when the system browser is used with a callback URL
 * that is not Bruno's default: the user has to run their own callback server for sign-in to return to Bruno.
 */
const CallbackUrlWarning = ({ callbackUrl, collection, item, readOnly, onUseDefault }) => {
  const useSystemBrowser = useSelector((state) => get(state.app.preferences, 'request.oauth2.useSystemBrowser', false));

  if (!useSystemBrowser || !isCustomCallbackUrl(callbackUrl, { collection, item })) {
    return null;
  }

  return <WarningPopover onUseDefault={readOnly ? undefined : () => onUseDefault(DEFAULT_CALLBACK_URL)} />;
};

export default CallbackUrlWarning;
