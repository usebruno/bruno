import http from 'node:http';
import { makeAxiosInstance } from './axios-instance';

describe('makeAxiosInstance IPv6 link-local zone identifier support', () => {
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
});
