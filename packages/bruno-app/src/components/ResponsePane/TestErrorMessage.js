import React from 'react';
import { toDisplayString } from '@usebruno/common/utils';

const formatError = (error) => {
  try {
    const value = error.message ?? error;
    return toDisplayString(value) || String(value) || 'Unknown error';
  } catch {
    return 'Unknown error';
  }
};

const TestErrorMessage = ({ error }) => error && (
  <>
    <br />
    <span className="error-message pl-8" role="alert">
      {formatError(error)}
    </span>
  </>
);

export default TestErrorMessage;
