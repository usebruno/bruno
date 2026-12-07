const RESULT_FIELDS = ['assertionResults', 'testResults', 'preRequestTestResults', 'postResponseTestResults'];

const filterFailedResults = (results) => {
  const failures = [];
  for (const result of results) {
    const detail = { ...result };
    let hasFailedCheck = false;
    for (const field of RESULT_FIELDS) {
      if (!Array.isArray(result[field])) continue;
      detail[field] = result[field].filter((check) => check.status === 'fail' || check.isScriptError === true);
      hasFailedCheck ||= detail[field].length > 0;
    }
    const hasRequestFailure = result.status === 'error' || result.status === 'fail' || (!result.skipped && result.status !== 'skipped' && Boolean(result.error));
    if (hasFailedCheck || hasRequestFailure) {
      failures.push(detail);
    }
  }
  return failures;
};

module.exports = { filterFailedResults };
