import { get } from 'lodash';
import { findMatchingClientCert, getConfiguredClientCertificates } from 'utils/auth';
import { getAllVariables } from 'utils/collections/index';
import { interpolateUrl } from 'utils/url';

// OpenSSL (Node) words alerts as "tlsv13 alert certificate required"; BoringSSL (Electron) as
// "TLSV1_ALERT_CERTIFICATE_REQUIRED". Only alerts are matched: a gRPC service can use phrases like
// "client certificate required" in its own status message, after the connection succeeded.
const CERTIFICATE_REQUIRED_PATTERNS = [
  /alert[\s_]certificate[\s_]required/i,
  /ssl\s+alert\s+number\s+116/i,
  // An alert is sent by the server, so these are about the client's certificate, not the server's.
  // Some servers also answer a missing certificate with "bad certificate".
  /alert[\s_](?:bad[\s_]certificate|unsupported[\s_]certificate|certificate[\s_](?:expired|revoked|unknown)|unknown[\s_]ca)/i
];

// Can be a missing client certificate, but other TLS negotiation failures produce it too.
const TLS_HANDSHAKE_FAILURE_PATTERN = /alert[\s_]handshake[\s_]failure/i;

const collectErrorText = (value, seen = new Set()) => {
  if (value === null || value === undefined) return [];
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object') return [];
  if (seen.has(value)) return [];
  seen.add(value);

  const parts = [];
  for (const key of ['code', 'message', 'details', 'reason', 'error', 'description']) {
    if (key in value) {
      parts.push(...collectErrorText(value[key], seen));
    }
  }
  return parts;
};

export const getClientCertificateErrorText = (error) => collectErrorText(error).join(' ');

export const getTlsClientCertificateIssue = (error) => {
  const text = getClientCertificateErrorText(error);
  if (!text) return null;

  if (CERTIFICATE_REQUIRED_PATTERNS.some((pattern) => pattern.test(text))) {
    return 'certificate-required';
  }

  if (TLS_HANDSHAKE_FAILURE_PATTERN.test(text)) {
    return 'handshake-failed';
  }

  return null;
};

// Describes the current settings, which may have changed since the request failed, so the text must
// not claim that a certificate was sent.
export const getClientCertificateGuidance = ({ issue, item, collection, preferences }) => {
  const variables = getAllVariables(collection, item);
  // A pre-request script can change the host, and certificates are selected for the URL actually sent.
  const url = get(item, 'requestSent.url') ?? get(item, 'draft.request.url') ?? get(item, 'request.url');
  const requestUrl = interpolateUrl({ url, variables });
  const certs = getConfiguredClientCertificates(collection, preferences).map((cert) => ({
    ...cert,
    domain: interpolateUrl({ url: cert?.domain, variables })
  }));
  const hasMatchingCert = Boolean(findMatchingClientCert(requestUrl, certs));

  if (issue === 'handshake-failed') {
    return {
      title: 'TLS handshake failed',
      message: hasMatchingCert
        ? 'The connection failed during the TLS handshake. A matching client certificate is configured. Send the request again, and if it still fails, check that the server accepts the certificate.'
        : 'The connection failed during the TLS handshake. If the server requires a client certificate, add or enable one under Client Certificates.'
    };
  }

  if (hasMatchingCert) {
    return {
      title: 'Client certificate required',
      message: 'A matching client certificate is configured. Send the request again, and if it still fails, check that the server accepts the certificate.'
    };
  }

  return {
    title: 'Client certificate required',
    message: 'The server requires a client certificate, but none is enabled for this host. Add or enable one under Client Certificates and try again.'
  };
};
