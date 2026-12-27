import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import get from 'lodash/get';
import classnames from 'classnames';
import QueryResponse from 'components/ResponsePane/QueryResponse/index';
import ResponseHeaders from 'components/ResponsePane/ResponseHeaders';
import StatusCode from 'components/ResponsePane/StatusCode';
import ResponseTime from 'components/ResponsePane/ResponseTime';
import ResponseSize from 'components/ResponsePane/ResponseSize';
import TestResults from 'components/ResponsePane/TestResults';
import TestResultsLabel from 'components/ResponsePane/TestResultsLabel';
import StyledWrapper from './StyledWrapper';
import SkippedRequest from 'components/ResponsePane/SkippedRequest';
import RunnerTimeline from 'components/ResponsePane/RunnerTimeline';
import ResponseAlertsSection from 'components/ResponsePane/ResponseAlertsSection';
import ResponseErrorsIcon from 'components/ResponsePane/ResponseErrorsIcon';
import useRequestLog from 'hooks/useRequestLog';
import { withStoredResults } from 'utils/request-logs';
import useResponsePaneErrors from 'hooks/useResponsePaneErrors';

const ResponsePane = ({ rightPaneWidth, item, collection }) => {
  const [selectedTab, setSelectedTab] = useState('response');

  const { preRequestTestResults, postResponseTestResults, error } = item;

  const maxPreviewSizeMB = useSelector((state) => state.app.preferences.response.maxPreviewSizeMB);
  const hasSettled = item.status === 'completed' || item.status === 'error';
  const stored = useRequestLog({ requestUid: item.requestUid, maxPreviewSizeMB, enabled: hasSettled });
  const { testResults, assertionResults } = withStoredResults(item, stored);
  const requestSent = stored.request ?? item.requestSent;
  const responseReceived = stored.response ?? item.responseReceived ?? {};

  const isResponseTabActive = selectedTab === 'response';
  const responsePaneErrors = useResponsePaneErrors(item, collection, {
    isResponseTabActive,
    showResponseTab: () => setSelectedTab('response')
  });

  const headers = get(responseReceived, 'headers', []);
  const status = get(responseReceived, 'status', 0);
  const size = get(responseReceived, 'size', 0);
  const duration = get(responseReceived, 'duration', 0);

  const selectTab = (tab) => setSelectedTab(tab);

  const getTabPanel = (tab) => {
    switch (tab) {
      case 'response': {
        return (
          <QueryResponse
            item={{ ...item, requestSent, response: responseReceived }}
            collection={collection}
            width={rightPaneWidth}
            disableRunEventListener={true}
            data={responseReceived.data}
            dataBuffer={responseReceived.dataBuffer}
            headers={responseReceived.headers}
            error={error}
            key={item.filename}
          />
        );
      }
      case 'headers': {
        return <ResponseHeaders headers={headers} />;
      }
      case 'timeline': {
        return (
          <RunnerTimeline
            request={requestSent}
            response={responseReceived}
            item={item}
            collection={collection}
          />
        );
      }
      case 'tests': {
        return (
          <TestResults
            results={testResults}
            assertionResults={assertionResults}
            preRequestTestResults={preRequestTestResults}
            postResponseTestResults={postResponseTestResults}
          />
        );
      }

      default: {
        return <div>404 | Not found</div>;
      }
    }
  };

  const getTabClassname = (tabName) => {
    return classnames(`tab select-none ${tabName}`, {
      active: tabName === selectedTab
    });
  };

  if (item.status === 'skipped') {
    return (
      <StyledWrapper className="flex h-full relative">
        <SkippedRequest />
      </StyledWrapper>
    );
  }

  const alertsSection = isResponseTabActive ? (
    <ResponseAlertsSection item={item} collection={collection} responsePaneErrors={responsePaneErrors} />
  ) : null;

  const errorsIcon = responsePaneErrors.isCardClosed ? (
    <div className="mr-2">
      <ResponseErrorsIcon count={responsePaneErrors.errors.length} onClick={responsePaneErrors.reopenCard} />
    </div>
  ) : null;

  return (
    <StyledWrapper className="flex flex-col h-full relative overflow-auto">
      <div className="flex items-center tabs overflow-visible" role="tablist">
        <div className={getTabClassname('response')} role="tab" onClick={() => selectTab('response')}>
          Response
        </div>
        <div className={getTabClassname('headers')} role="tab" onClick={() => selectTab('headers')}>
          Headers
          {headers?.length > 0 && <sup className="ml-1 font-medium">{headers.length}</sup>}
        </div>
        <div className={getTabClassname('timeline')} role="tab" onClick={() => selectTab('timeline')}>
          Timeline
        </div>
        <div className={getTabClassname('tests')} role="tab" onClick={() => selectTab('tests')}>
          <TestResultsLabel
            results={testResults}
            assertionResults={assertionResults}
            preRequestTestResults={preRequestTestResults}
            postResponseTestResults={postResponseTestResults}
          />
        </div>
        <div className="flex flex-grow justify-end items-center">
          {errorsIcon}
          <StatusCode status={status} />
          <ResponseTime duration={duration} />
          <ResponseSize size={size} />
        </div>
      </div>
      <section className="flex flex-col pt-3 flex-grow overflow-auto">
        {alertsSection}
        <div className={classnames('flex-1', { hidden: responsePaneErrors.isCardFullPane })}>
          {getTabPanel(selectedTab)}
        </div>
      </section>
    </StyledWrapper>
  );
};

export default ResponsePane;
