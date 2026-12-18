import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'providers/Theme';
import ResponseEnvironmentContext from './index';

const renderWithTheme = (ui) => render(ui, { wrapper: ThemeProvider });

describe('ResponseEnvironmentContext', () => {
  it('renders nothing for legacy responses without executionContext', () => {
    const { container } = renderWithTheme(<ResponseEnvironmentContext executionContext={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when no environment was selected at execution time', () => {
    const { container } = renderWithTheme(
      <ResponseEnvironmentContext
        executionContext={{ collectionEnvironment: null, globalEnvironment: null }}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders only collection environment when global environment is null', () => {
    renderWithTheme(
      <ResponseEnvironmentContext
        executionContext={{
          collectionEnvironment: { uid: 'env-1', name: 'Production' },
          globalEnvironment: null
        }}
      />
    );

    const container = screen.getByTestId('response-environment-context');
    expect(container).toBeInTheDocument();
    expect(container).toHaveTextContent('Executed with Collection: Production');
    expect(screen.getByTestId('response-collection-environment')).toHaveTextContent('Collection: Production');
    expect(screen.queryByTestId('response-global-environment')).not.toBeInTheDocument();
  });

  it('renders only global environment when collection environment is null', () => {
    renderWithTheme(
      <ResponseEnvironmentContext
        executionContext={{
          collectionEnvironment: null,
          globalEnvironment: { uid: 'genv-1', name: 'Company' }
        }}
      />
    );

    expect(screen.queryByTestId('response-collection-environment')).not.toBeInTheDocument();
    expect(screen.getByTestId('response-global-environment')).toHaveTextContent('Global: Company');
  });

  it('distinguishes collection and global environments when both are selected', () => {
    renderWithTheme(
      <ResponseEnvironmentContext
        executionContext={{
          collectionEnvironment: { uid: 'env-1', name: 'Production' },
          globalEnvironment: { uid: 'genv-1', name: 'Company' }
        }}
      />
    );

    expect(screen.getByTestId('response-collection-environment')).toHaveTextContent('Collection: Production');
    expect(screen.getByTestId('response-global-environment')).toHaveTextContent('Global: Company');
  });

  it('exposes the full environment name in the title attribute for long names', () => {
    const longName = 'Very-Long-Production-Environment-Name-With-Many-Segments-For-Narrow-Pane';
    renderWithTheme(
      <ResponseEnvironmentContext
        executionContext={{
          collectionEnvironment: { uid: 'env-long', name: longName },
          globalEnvironment: null
        }}
      />
    );

    const badge = screen.getByTestId('response-collection-environment');
    expect(badge).toHaveAttribute('title', `Collection: ${longName}`);
    expect(badge).toHaveTextContent(longName);
  });

  it('updates the displayed environment when a new response executionContext arrives', () => {
    const { rerender } = renderWithTheme(
      <ResponseEnvironmentContext
        executionContext={{
          collectionEnvironment: { uid: 'env-1', name: 'Production' },
          globalEnvironment: { uid: 'genv-1', name: 'Company' }
        }}
      />
    );

    expect(screen.getByTestId('response-collection-environment')).toHaveTextContent('Collection: Production');
    expect(screen.getByTestId('response-global-environment')).toHaveTextContent('Global: Company');

    rerender(
      <ResponseEnvironmentContext
        executionContext={{
          collectionEnvironment: { uid: 'env-2', name: 'Development' },
          globalEnvironment: { uid: 'genv-2', name: 'Personal' }
        }}
      />
    );

    expect(screen.getByTestId('response-collection-environment')).toHaveTextContent('Collection: Development');
    expect(screen.getByTestId('response-global-environment')).toHaveTextContent('Global: Personal');
  });
});
