const fs = require('fs');
const { getRunnerSummary } = require('@usebruno/common/runner');

// Keep request names on one table row and render Markdown and HTML as text.
const escapeCell = (value) => String(value ?? '')
  .replace(/[\r\n]+/g, ' ')
  .replace(/[\\`*_{}[\]()<>|!&~]/g, (char) => `&#${char.charCodeAt(0)};`);

const makeMarkdownOutput = ({ summary, results }, outputPath) => {
  const lines = [
    '# Bruno run report',
    '',
    `Requests: ${summary.totalRequests} total, ${summary.passedRequests} passed, ${summary.failedRequests} failed, ${summary.errorRequests} errors, ${summary.skippedRequests} skipped`,
    '',
    '| Request | Result | HTTP | Tests passed | Assertions passed |',
    '| --- | --- | --- | --- | --- |'
  ];

  for (const result of results) {
    // A completed HTTP request can still have failed tests or assertions.
    const row = getRunnerSummary([result]);
    const name = escapeCell(result.name);
    if (row.skippedRequests) {
      lines.push(`| ${name} | Skipped | - | - | - |`);
      continue;
    }

    let outcome = 'Passed';
    if (row.failedRequests) outcome = 'Failed';
    else if (row.errorRequests) outcome = 'Error';

    const status = result.response?.status;
    const http = Number.isInteger(status) ? status : '-';
    const passed = row.passedTests + row.passedPreRequestTests + row.passedPostResponseTests;
    const total = row.totalTests + row.totalPreRequestTests + row.totalPostResponseTests;
    lines.push(`| ${name} | ${outcome} | ${http} | ${passed}/${total} | ${row.passedAssertions}/${row.totalAssertions} |`);
  }

  fs.writeFileSync(outputPath, lines.join('\n') + '\n');
};

module.exports = makeMarkdownOutput;
