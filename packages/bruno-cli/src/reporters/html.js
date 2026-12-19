const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateHtmlReportChunks } = require('@usebruno/common/runner');
const { CLI_VERSION } = require('../constants');

const writeChunks = (fd, chunks) => {
  try {
    for (const chunk of chunks) {
      fs.writeFileSync(fd, chunk);
    }
  } finally {
    fs.closeSync(fd);
  }
};

function* readChunks(fd) {
  const buffer = Buffer.alloc(64 * 1024);
  let bytesRead;
  while ((bytesRead = fs.readSync(fd, buffer)) > 0) {
    yield buffer.subarray(0, bytesRead);
  }
}

// Stage replacements until serialization succeeds. Writing through the destination
// instead of renaming over it preserves permissions and follows symlinks.
const replaceReport = (outputPath, chunks) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-report-'));
  try {
    const staged = path.join(dir, 'report.html');
    writeChunks(fs.openSync(staged, 'wx'), chunks);
    const source = fs.openSync(staged, 'r');
    try {
      writeChunks(fs.openSync(outputPath, 'w'), readChunks(source));
    } finally {
      fs.closeSync(source);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
};

const writeReport = (outputPath, chunks) => {
  let fd;
  try {
    fd = fs.openSync(outputPath, 'wx');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return replaceReport(outputPath, chunks);
  }

  try {
    writeChunks(fd, chunks);
  } catch (error) {
    try {
      fs.rmSync(outputPath, { force: true });
    } catch {
      // Keep the original write error if another process has locked the partial file.
    }
    throw error;
  }
};

const makeHtmlOutput = async (results, outputPath, { runStartTime, runCompletionTime, environment = null } = {}) => {
  let runnerResults = results;
  if (!results) {
    runnerResults = [];
  } else if (results.results) {
    // Convert CLI format to expected format: array of { iterationIndex, results, summary }
    runnerResults = [{
      iterationIndex: 0,
      results: results.results,
      summary: results.summary
    }];
  } else if (Array.isArray(results)) {
    runnerResults = results;
  }

  const chunks = generateHtmlReportChunks({
    runnerResults: runnerResults,
    version: `v${CLI_VERSION}`,
    environment: environment,
    runStartTime: runStartTime,
    runCompletionTime: runCompletionTime
  });
  writeReport(outputPath, chunks);
};

module.exports = makeHtmlOutput;
