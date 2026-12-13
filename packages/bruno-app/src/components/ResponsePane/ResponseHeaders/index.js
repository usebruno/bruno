import React, { useRef } from 'react';
import StyledWrapper from './StyledWrapper';
import { usePersistedState } from 'hooks/usePersistedState';
import { useTrackScroll } from 'hooks/useTrackScroll';

export const sortResponseHeaders = (headers, sortMode = 'default') => {
  const entries = Object.entries(headers);
  if (sortMode === 'default') {
    return entries;
  }
  const direction = sortMode === 'desc' ? -1 : 1;
  return entries.sort(([firstName], [secondName]) => direction * firstName.localeCompare(secondName, undefined, { sensitivity: 'base' }));
};

const ResponseHeaders = ({ headers, item, sortMode }) => {
  const headersArray = typeof headers === 'object' ? sortResponseHeaders(headers, sortMode) : [];
  const wrapperRef = useRef(null);
  const [scroll, setScroll] = usePersistedState({ key: `response-headers-scroll-${item?.uid}`, default: 0 });
  useTrackScroll({ ref: wrapperRef, selector: '.response-tab-content', onChange: setScroll, initialValue: scroll });

  return (
    <StyledWrapper className="w-full" ref={wrapperRef}>
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <td>Name</td>
              <td>Value</td>
            </tr>
          </thead>
          <tbody>
            {headersArray && headersArray.length
              ? headersArray.map((header, index) => {
                  return (
                    <tr key={index}>
                      <td className="key" data-testid="response-header-key">{header[0]}</td>
                      <td className="value" data-testid="response-header-value">{header[1]}</td>
                    </tr>
                  );
                })
              : null}
          </tbody>
        </table>
      </div>
    </StyledWrapper>
  );
};
export default ResponseHeaders;
