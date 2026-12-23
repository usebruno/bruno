import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'providers/Theme';
import { getTlsClientCertificateIssue } from 'utils/network/client-certificate-error';
import ClientCertificateError from './index';

const OPENSSL_CERT_REQUIRED = 'error:0A00045C:SSL routines:ssl3_read_bytes:tlsv13 alert certificate required:SSL alert number 116';

const renderError = ({ item = {}, collection = {}, globalCerts = [], error = OPENSSL_CERT_REQUIRED } = {}) => {
  const store = configureStore({
    reducer: (state = {
      app: {
        preferences: {
          request: {
            clientCertificates: { certs: globalCerts }
          }
        }
      }
    }) => state
  });
  jest.spyOn(store, 'dispatch');

  const utils = render(
    <Provider store={store}>
      <ThemeProvider>
        <ClientCertificateError
          error={error}
          issue={getTlsClientCertificateIssue(error)}
          item={{
            request: { url: 'https://api.example.com/users' },
            ...item
          }}
          collection={{
            uid: 'col-1',
            ...collection
          }}
        />
      </ThemeProvider>
    </Provider>
  );

  return { ...utils, store };
};

describe('ClientCertificateError', () => {
  it('shows a human-friendly message when no certificate is configured for the host', () => {
    renderError();

    const card = screen.getByTestId('client-certificate-error');
    expect(card).toHaveAttribute('data-issue', 'certificate-required');
    expect(screen.getByRole('alert')).toHaveTextContent('Client certificate required');
    expect(screen.getByRole('alert')).toHaveTextContent('The server requires a client certificate, but none is enabled for this host');
    expect(screen.getByRole('alert')).not.toHaveTextContent('api.example.com');
    expect(screen.getByText(OPENSSL_CERT_REQUIRED)).toBeInTheDocument();
  });

  it('does not count a disabled certificate as configured', () => {
    renderError({
      collection: {
        brunoConfig: {
          clientCertificates: {
            certs: [{ domain: '*.example.com', disabled: true }]
          }
        }
      }
    });

    expect(screen.getByRole('alert')).toHaveTextContent('none is enabled for this host');
    expect(screen.getByRole('alert')).not.toHaveTextContent('api.example.com');
  });

  it('suggests resending when a matching certificate is configured', () => {
    renderError({
      collection: {
        brunoConfig: {
          clientCertificates: {
            certs: [{ domain: '*.example.com' }]
          }
        }
      }
    });

    expect(screen.getByRole('alert')).toHaveTextContent('A matching client certificate is configured. Send the request again');
  });

  it('finds matching certificates in global preferences', () => {
    renderError({
      globalCerts: [{ domain: '*.example.com' }]
    });

    expect(screen.getByRole('alert')).toHaveTextContent('A matching client certificate is configured. Send the request again');
  });

  it('resolves variables in the request url and certificate domain before matching', () => {
    renderError({
      item: { request: { url: '{{baseUrl}}/users' } },
      collection: {
        runtimeVariables: { baseUrl: 'https://api.example.com', certHost: '*.example.com' },
        brunoConfig: { clientCertificates: { certs: [{ domain: '{{certHost}}' }] } }
      }
    });

    expect(screen.getByRole('alert')).toHaveTextContent('A matching client certificate is configured');
  });

  it('matches certificates against the url that was sent, not the one in the editor', () => {
    renderError({
      item: { requestSent: { url: 'https://mtls.other.test/users' } },
      collection: { brunoConfig: { clientCertificates: { certs: [{ domain: 'api.example.com' }] } } }
    });

    expect(screen.getByRole('alert')).toHaveTextContent('none is enabled for this host');
  });

  it('renders a softer hint for generic TLS handshake failures', () => {
    renderError({
      error: 'error:0A000410:SSL routines:ssl3_read_bytes:tls alert handshake failure'
    });

    expect(screen.getByTestId('client-certificate-error')).toHaveAttribute('data-issue', 'handshake-failed');
    expect(screen.getByRole('alert')).toHaveTextContent('TLS handshake failed');
    expect(screen.getByRole('alert')).toHaveTextContent(/If the server requires a client certificate/i);
  });

  it('offers both certificate settings inside the alert', () => {
    renderError();

    const alert = within(screen.getByRole('alert'));
    expect(alert.getByRole('button', { name: 'Collection Client Certificates' })).toBeInTheDocument();
    expect(alert.getByRole('button', { name: 'Global Client Certificates' })).toBeInTheDocument();
  });

  it('navigates to collection client certificate settings', () => {
    const { store } = renderError();
    fireEvent.click(screen.getByTestId('client-certificate-open-collection-settings'));

    expect(store.dispatch.mock.calls.map(([action]) => action.type)).toEqual(expect.arrayContaining([
      'tabs/addTab',
      'collections/updateSettingsSelectedTab',
      'collections/updateSettingsSection'
    ]));
  });

  it('navigates to preferences client certificates', () => {
    const { store } = renderError();
    fireEvent.click(screen.getByTestId('client-certificate-open-preferences'));

    expect(store.dispatch.mock.calls.map(([action]) => action.type)).toEqual(expect.arrayContaining([
      'app/updateActivePreferencesTab',
      'tabs/addTab'
    ]));
  });
});
