import { formatRowPath } from './collection-row-path';

describe('formatRowPath', () => {
  it.each([
    ['/Users/me/work/payments', 'payments', '/Users/me', '~/work'],
    ['/Users/me/work/payments', 'Payments', '/Users/me', '~/work/payments'],
    ['/Users/me/a/b/c/d/api', 'api', '/Users/me', '~/a/b/c/d'],
    ['/Users/me/work/acme/apis/v2/payments/core', 'core', '/Users/me', '~/work/…/v2/payments'],
    ['/Users/Shared/work/payments', 'payments', '/Users/me', '/Users/Shared/work'],
    ['/srv/apis/billing', 'billing', '/Users/me', '/srv/apis'],
    ['/api', 'api', '/Users/me', '/'],
    ['C:\\Users\\me\\work\\api', 'api', 'C:\\Users\\me', '~/work'],
    ['D:\\apis\\billing', 'billing', 'C:\\Users\\me', 'D:/apis'],
    ['\\\\server\\share\\api', 'api', 'C:\\Users\\me', '//server/share'],
    ['\\\\nas\\team\\bruno\\payments\\api', 'api', 'C:\\Users\\me', '//nas/team/bruno/payments'],
    ['\\\\nas\\team\\a\\b\\bruno\\payments\\api', 'api', 'C:\\Users\\me', '//nas/team/…/bruno/payments'],
    ['\\\\wsl.localhost\\Ubuntu\\home\\me\\work\\api', 'api', 'C:\\Users\\me', '//wsl.localhost/Ubuntu/home/me/work']
  ])('shows %s named %s with the home folder %s as %s', (pathname, name, homePath, shown) => {
    expect(formatRowPath(pathname, name, homePath)).toBe(shown);
  });
});
