import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import themes from 'themes/index';
import MockResponseRequestPane from './index';

jest.mock('components/ResponseExample/ResponseExampleRequestPane/ResponseExampleUrlBar', () => () => (
  <div data-testid="url-bar" />
));

jest.mock('../MockResponseRules', () => () => <div data-testid="rules-panel" />);

const item = {
  uid: 'item-1',
  examples: [{ uid: 'example-1', request: { url: '/users/:userId', method: 'GET' } }]
};

const pane = (props = {}) => (
  <ThemeProvider theme={themes.light}>
    <MockResponseRequestPane
      item={item}
      collection={{}}
      exampleUid="example-1"
      editMode={false}
      rules={{ operator: 'AND', conditions: [] }}
      onRulesChange={jest.fn()}
      onTry={jest.fn()}
      onStartServer={jest.fn()}
      onOpenAsRequest={jest.fn()}
      onEditToggle={jest.fn()}
      onSave={jest.fn()}
      isServerRunning={false}
      mockServerPort={4000}
      {...props}
    />
  </ThemeProvider>
);

const renderPane = (props = {}) => render(pane(props));

describe('MockResponseRequestPane', () => {
  it('offers the demo request and the try actions outside edit mode', () => {
    renderPane();

    expect(screen.getByTestId('tab-demo-request')).toBeInTheDocument();
    expect(screen.getByTestId('mock-response-start-server-btn')).toBeInTheDocument();
    expect(screen.getByTestId('mock-response-try-options-btn')).toBeInTheDocument();
  });

  it('hides the demo request and every try action while editing', () => {
    renderPane({ editMode: true });

    expect(screen.queryByTestId('tab-demo-request')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-response-start-server-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-response-try-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-response-try-options-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('rules-panel')).toBeInTheDocument();
  });

  it('shows rules while editing even if the demo request was open, and returns to it after', () => {
    const { rerender } = renderPane();
    fireEvent.click(screen.getByTestId('tab-demo-request'));
    expect(screen.getByTestId('mock-response-demo-request')).toBeInTheDocument();

    rerender(pane({ editMode: true }));
    expect(screen.getByTestId('rules-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-response-demo-request')).not.toBeInTheDocument();

    rerender(pane({ editMode: false }));
    expect(screen.getByTestId('mock-response-demo-request')).toBeInTheDocument();
  });
});
