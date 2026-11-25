const http = require('node:http');
const https = require('node:https');

const TRANSPORT_WRAPPED_MARKER = '__contentLengthWithTransferEncodingTransport';

/**
 * Replaces the request's axios transport with one that hands each Node request (and optionally its response) to
 * the callbacks. It wraps the existing transport so it composes with omit-connection, and wraps only once even when
 * the request interceptor runs again for a redirect hop.
 */
export const wrapTransport = (config, prepareRequest, prepareResponse) => {
  if (config.transport?.[TRANSPORT_WRAPPED_MARKER]) {
    return;
  }

  const existingTransport = config.transport;
  config.transport = {
    [TRANSPORT_WRAPPED_MARKER]: true,
    request(options, callback) {
      const nodeTransport = options?.protocol === 'https:' ? https : http;
      const clientRequest = (existingTransport || nodeTransport).request(options, prepareResponse ? undefined : callback);
      if (prepareResponse) {
        // Listeners run in order, so the response is prepared before axios's callback reads its headers
        clientRequest.once('response', (response) => prepareResponse(clientRequest, response));
        clientRequest.once('response', callback);
      }
      prepareRequest(clientRequest);
      return clientRequest;
    }
  };
};
