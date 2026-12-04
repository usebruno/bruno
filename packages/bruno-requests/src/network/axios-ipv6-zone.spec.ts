import http from 'node:http';
import {
  makeAxiosInstance,
  applyIpv6ZoneSupport,
  resolveZonedRedirectUrl,
  cleanupRedirectIpv6Metadata
} from './axios-instance';
import { getSessionKey, buildTlsConnectOptions, hasLiveSession } from '../utils/http2';
import { HttpVersionMode } from '@usebruno/common';
import { isSameOrigin } from '@usebruno/common/utils';

describe('IPv6 link-local zone identifier support (HTTP/1.1, redirects, HTTP/2)', () => {
  it('normalizes bracketed IPv6 zone URL, preserves Host header, and passes decoded zone ID to agent socket', async () => {
    const baseAgent = new http.Agent({ keepAlive: false });
    let capturedConnectOptions: any = null;

    baseAgent.createConnection = ((options: any) => {
      capturedConnectOptions = options;
      const err: any = new Error('Simulated socket connect');
      err.code = 'ECONNREFUSED';
      throw err;
    }) as any;

    const instance = makeAxiosInstance({ httpAgent: baseAgent });

    await expect(
      instance.get('http://[fe80::1%25eth1]:8080/api/health')
    ).rejects.toThrow('Simulated socket connect');

    expect(capturedConnectOptions).not.toBeNull();
    expect(capturedConnectOptions.host).toBe('fe80::1%eth1');
    expect(Number(capturedConnectOptions.port)).toBe(8080);
    expect(capturedConnectOptions.headers.Host || capturedConnectOptions.headers.host).toBe('[fe80::1%25eth1]:8080');
  });

  it('isolates socket pools across distinct zone identifiers on the same IPv6 address', () => {
    const sharedBaseAgent = new http.Agent({ keepAlive: true });

    const configEth1: any = {
      url: 'http://[fe80::1%25eth1]:8080/status',
      headers: {},
      httpAgent: sharedBaseAgent
    };
    const configEth2: any = {
      url: 'http://[fe80::1%25eth2]:8080/status',
      headers: {},
      httpAgent: sharedBaseAgent
    };
    const configEth1Repeat: any = {
      url: 'http://[fe80::1%25eth1]:8080/other',
      headers: {},
      httpAgent: sharedBaseAgent
    };

    applyIpv6ZoneSupport(configEth1);
    applyIpv6ZoneSupport(configEth2);
    applyIpv6ZoneSupport(configEth1Repeat);

    expect(configEth1.httpAgent).not.toBe(sharedBaseAgent);
    expect(configEth2.httpAgent).not.toBe(sharedBaseAgent);
    expect(configEth1.httpAgent).not.toBe(configEth2.httpAgent);
    expect(configEth1.httpAgent.freeSockets).not.toBe(configEth2.httpAgent.freeSockets);
    expect(configEth1.httpAgent.sockets).not.toBe(configEth2.httpAgent.sockets);
    expect(configEth1.httpAgent).toBe(configEth1Repeat.httpAgent);
  });

  it('applies zone override only when connection target matches the normalized IPv6 address', () => {
    const seenHosts: string[] = [];
    const baseAgent = new http.Agent({ keepAlive: false });
    baseAgent.createConnection = ((options: any) => {
      seenHosts.push(options.host);
      return {} as any;
    }) as any;

    const config: any = {
      url: 'http://[fe80::1%25eth1]:8080/redirect',
      headers: {},
      httpAgent: baseAgent
    };
    applyIpv6ZoneSupport(config);

    config.httpAgent.createConnection({ host: 'fe80::1', port: 8080 });
    config.httpAgent.createConnection({ host: 'example.com', port: 8080 });

    expect(seenHosts).toEqual(['fe80::1%eth1', 'example.com']);
  });

  it('preserves zone across relative redirects and removes auto-generated Host header on cross-authority redirects', () => {
    const config: any = {
      url: 'http://[fe80::1%25eth1]:8080/start',
      headers: {}
    };
    applyIpv6ZoneSupport(config);
    expect(config.headers.Host).toBe('[fe80::1%25eth1]:8080');
    expect(config.__generatedIpv6HostHeader).toBe(true);

    // 1. Relative redirect preserves %25eth1
    const relativeTarget = resolveZonedRedirectUrl(config, '/next?step=2');
    expect(relativeTarget).toBe('http://[fe80::1%25eth1]:8080/next?step=2');

    // 2. Cross-authority redirect drops generated Host header while preserving explicit user Host header
    const crossRedirectConfig: any = {
      ...config,
      url: 'http://example.com:8080/other',
      headers: { ...config.headers }
    };
    cleanupRedirectIpv6Metadata(crossRedirectConfig);
    applyIpv6ZoneSupport(crossRedirectConfig);
    expect(crossRedirectConfig.headers.Host).toBeUndefined();

    // 3. Explicit user Host header is never removed
    const customHostConfig: any = {
      url: 'http://[fe80::1%25eth1]:8080/start',
      headers: { Host: 'custom.local' }
    };
    applyIpv6ZoneSupport(customHostConfig);
    expect(customHostConfig.__generatedIpv6HostHeader).toBeUndefined();
    cleanupRedirectIpv6Metadata(customHostConfig);
    expect(customHostConfig.headers.Host).toBe('custom.local');
  });

  it('separates HTTP/2 session keys by zone and passes decoded zone host to TLS connect options without SNI', () => {
    const keyEth1 = getSessionKey({
      origin: 'https://[fe80::1]:443',
      ipv6HostWithZone: 'fe80::1%eth1'
    });
    const keyEth2 = getSessionKey({
      origin: 'https://[fe80::1]:443',
      ipv6HostWithZone: 'fe80::1%eth2'
    });
    expect(keyEth1).not.toBe(keyEth2);

    const tlsConnectOpts = buildTlsConnectOptions({
      hostname: '[fe80::1]',
      port: 443,
      mode: HttpVersionMode.Http2,
      ipv6HostWithZone: 'fe80::1%eth1'
    });
    expect(tlsConnectOpts.host).toBe('fe80::1%eth1');
    expect(tlsConnectOpts.servername).toBeUndefined();
  });

  it('retains IPv6 zone metadata across same-request HTTP/2 retries and compares zoned origins accurately', () => {
    const config: any = {
      url: 'https://[fe80::1%25eth1]:443/stream',
      headers: {}
    };
    applyIpv6ZoneSupport(config);
    expect(config.url).toBe('https://[fe80::1]:443/stream');
    expect(config.__ipv6ZoneInfo?.ipv6HostWithZone).toBe('fe80::1%eth1');

    // Simulate HTTP/2 retry resubmitting config with already-normalized URL
    applyIpv6ZoneSupport(config);
    expect(config.__ipv6ZoneInfo?.ipv6HostWithZone).toBe('fe80::1%eth1');
    expect(config.headers.Host).toBe('[fe80::1%25eth1]:443');

    // Same-zone origin matches; cross-zone or cross-host origin does not
    expect(isSameOrigin('http://[fe80::1%25eth1]:8080/a', 'http://[fe80::1%25eth1]:8080/b')).toBe(true);
    expect(isSameOrigin('http://[fe80::1%25eth1]:8080/a', 'http://[fe80::1%25eth2]:8080/b')).toBe(false);
    expect(isSameOrigin('http://[fe80::1%25eth1]:8080/a', 'http://example.com:8080/b')).toBe(false);

    // hasLiveSession accepts zone parameter without throwing
    expect(hasLiveSession({ origin: 'https://[fe80::1]:443', ipv6HostWithZone: 'fe80::1%eth1' })).toBe(false);
  });

  it('handles CLI setupProxyAgents and preserves zone isolation across proxy and redirect flows', async () => {
    const { setupProxyAgents } = require('../../../bruno-cli/src/utils/proxy-util');

    const reqConfig: any = {
      url: 'http://[fe80::1%25eth1]:8080/api/status',
      headers: { Authorization: 'Bearer secret-token' }
    };

    await setupProxyAgents({
      requestConfig: reqConfig,
      proxyMode: 'off',
      httpsAgentRequestFields: { keepAlive: true }
    });

    // Original zoned URL is preserved for the Axios request interceptor
    expect(reqConfig.url).toBe('http://[fe80::1%25eth1]:8080/api/status');

    // Apply IPv6 zone support and verify same-zone vs cross-zone origin classification
    applyIpv6ZoneSupport(reqConfig);
    expect(reqConfig.url).toBe('http://[fe80::1]:8080/api/status');
    expect(reqConfig.headers.Host).toBe('[fe80::1%25eth1]:8080');

    const sameZoneTarget = resolveZonedRedirectUrl(reqConfig, '/api/next');
    expect(sameZoneTarget).toBe('http://[fe80::1%25eth1]:8080/api/next');
    expect(isSameOrigin(resolveZonedRedirectUrl(reqConfig, reqConfig.url), sameZoneTarget)).toBe(true);

    const crossZoneTarget = 'http://[fe80::1%25eth2]:8080/api/next';
    expect(isSameOrigin(resolveZonedRedirectUrl(reqConfig, reqConfig.url), crossZoneTarget)).toBe(false);
  });
});
