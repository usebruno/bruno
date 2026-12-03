import http from 'node:http';
import { makeAxiosInstance, applyIpv6ZoneSupport } from './axios-instance';

describe('makeAxiosInstance & applyIpv6ZoneSupport IPv6 link-local zone identifier support', () => {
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
    // Distinct zones must get independent Agent instances with separate sockets/freeSockets maps
    expect(configEth1.httpAgent).not.toBe(configEth2.httpAgent);
    expect(configEth1.httpAgent.freeSockets).not.toBe(configEth2.httpAgent.freeSockets);
    expect(configEth1.httpAgent.sockets).not.toBe(configEth2.httpAgent.sockets);
    // Same zone reuses the same pooled Agent instance
    expect(configEth1.httpAgent).toBe(configEth1Repeat.httpAgent);
  });

  it('applies zone override only when connection target matches the normalized IPv6 address (redirect safety)', () => {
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

    // Matching target receives decoded zone-qualified host
    config.httpAgent.createConnection({ host: 'fe80::1', port: 8080 });
    // Redirected target to a different host must NOT be rewritten to fe80::1%eth1
    config.httpAgent.createConnection({ host: 'example.com', port: 8080 });

    expect(seenHosts).toEqual(['fe80::1%eth1', 'example.com']);
  });
});
