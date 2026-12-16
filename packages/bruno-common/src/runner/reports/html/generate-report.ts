import type { T_RunnerRequestExecutionResult, T_RunnerResults } from '../../types';
import { isHtmlContentType, getContentType, redactImageData } from '../../utils';
import { htmlTemplateChunks } from './template';

type HtmlReportOptions = {
  runnerResults: T_RunnerResults[];
  version?: string;
  environment?: string | null;
  runStartTime?: string;
  runCompletionTime?: string;
};

const prepareResult = (result: T_RunnerRequestExecutionResult) => {
  const { request, response } = result || {};
  const requestContentType = request?.headers ? getContentType(request?.headers) : '';
  const responseContentType = response?.headers ? getContentType(response?.headers) : '';
  return {
    ...result,
    request: {
      ...result.request,
      data: request?.data ? redactImageData(request?.data, requestContentType) : request?.data,
      isHtml: isHtmlContentType(requestContentType)
    },
    response: {
      ...result.response,
      data: response?.data ? redactImageData(response?.data, responseContentType) : response?.data,
      isHtml: isHtmlContentType(responseContentType)
    }
  };
};

// Keep only one serialized request/response pair in memory when writing a report to disk.
function* serializeReport({ runnerResults, version = '', environment = null, runStartTime = '', runCompletionTime = '' }: HtmlReportOptions) {
  yield '{"results":[';
  for (const [index, { iterationIndex, results, summary }] of runnerResults.entries()) {
    if (index) yield ',';
    yield iterationIndex === undefined ? '{"results":[' : `{"iterationIndex":${JSON.stringify(iterationIndex)},"results":[`;
    for (const [i, result] of results.entries()) {
      const json = JSON.stringify(prepareResult(result));
      yield i ? ',' + json : json;
    }
    yield summary === undefined ? ']}' : `],"summary":${JSON.stringify(summary)}}`;
  }
  yield `],"version":${JSON.stringify(version)},"environment":${JSON.stringify(environment)},`;
  yield `"runStartTime":${JSON.stringify(runStartTime)},"runCompletionTime":${JSON.stringify(runCompletionTime)}}`;
}

const generateHtmlReportChunks = (options: HtmlReportOptions) => htmlTemplateChunks(serializeReport(options));

const generateHtmlReport = (options: HtmlReportOptions): string => Array.from(generateHtmlReportChunks(options)).join('');

export { generateHtmlReport, generateHtmlReportChunks };
