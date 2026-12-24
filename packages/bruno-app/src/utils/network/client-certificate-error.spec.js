import {
  getClientCertificateErrorText,
  getTlsClientCertificateIssue
} from './client-certificate-error';

const OPENSSL_CERT_REQUIRED = 'C05985F201000000:error:0A00045C:SSL routines:ssl3_read_bytes:tlsv13 alert certificate required:ssl/record/rec_layer_s3.c:921:SSL alert number 116\n';

describe('client certificate error detection', () => {
  it('detects an OpenSSL certificate-required alert', () => {
    expect(getTlsClientCertificateIssue(OPENSSL_CERT_REQUIRED)).toBe('certificate-required');
  });

  it('detects Node error codes and peer certificate messages', () => {
    expect(getTlsClientCertificateIssue('ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED')).toBe('certificate-required');
    expect(getTlsClientCertificateIssue('1288490911776:error:1000045c:SSL routines:OPENSSL_internal:TLSV1_ALERT_CERTIFICATE_REQUIRED')).toBe('certificate-required');
    expect(getTlsClientCertificateIssue('ERR_SSL_PEER_DID_NOT_RETURN_A_CERTIFICATE')).toBe('certificate-required');
    expect(getTlsClientCertificateIssue('SSL routines:SSL3_GET_CLIENT_CERTIFICATE:peer did not return a certificate')).toBe('certificate-required');
    expect(getTlsClientCertificateIssue('400 No required SSL certificate was sent')).toBe('certificate-required');
  });

  it('detects error objects with nested TLS messages', () => {
    const grpcError = {
      code: 14,
      details: 'No connection established. Last error: C059:error:0A00045C:SSL routines:ssl3_read_bytes:tlsv13 alert certificate required'
    };

    expect(getTlsClientCertificateIssue(grpcError)).toBe('certificate-required');
    expect(getClientCertificateErrorText(grpcError)).toContain('tlsv13 alert certificate required');
  });

  it('treats a generic TLS handshake failure as a softer hint', () => {
    const message = 'write EPROTO C059:error:0A000410:SSL routines:ssl3_read_bytes:tls alert handshake failure:ssl/record/rec_layer_s3.c:921';

    expect(getTlsClientCertificateIssue(message)).toBe('handshake-failed');
  });

  it('detects the BoringSSL wording of a handshake failure', () => {
    expect(getTlsClientCertificateIssue('error:10000410:SSL routines:OPENSSL_internal:SSLV3_ALERT_HANDSHAKE_FAILURE')).toBe('handshake-failed');
  });

  it('detects alerts sent when the server rejects the client certificate', () => {
    expect(getTlsClientCertificateIssue('SSL routines:ssl3_read_bytes:tlsv1 alert unknown ca')).toBe('certificate-required');
    expect(getTlsClientCertificateIssue('SSL routines:OPENSSL_internal:SSLV3_ALERT_BAD_CERTIFICATE')).toBe('certificate-required');
  });

  it('ignores application errors that mention a certificate', () => {
    expect(getTlsClientCertificateIssue({ code: 9, details: 'Medical certificate required' })).toBeNull();
  });

  it('ignores unrelated network errors', () => {
    expect(getTlsClientCertificateIssue('Error: self signed certificate in certificate chain')).toBeNull();
    expect(getTlsClientCertificateIssue('connect ECONNREFUSED 127.0.0.1:443')).toBeNull();
    expect(getTlsClientCertificateIssue('Request timed out')).toBeNull();
    expect(getTlsClientCertificateIssue(null)).toBeNull();
  });
});
