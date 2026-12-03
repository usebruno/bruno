import * as platformUtils from 'utils/common/platform';
import { tildify } from './collection-location';

jest.mock('utils/common/platform', () => ({
  ...jest.requireActual('utils/common/platform'),
  isWindowsOS: jest.fn()
}));

describe('tildify', () => {
  beforeEach(() => {
    platformUtils.isWindowsOS.mockReturnValue(false);
  });

  it.each([
    ['/Users/me/work/api', '/Users/me', '~/work/api'],
    ['/Users/me', '/Users/me', '~'],
    ['/home/me/work', '/home/me/', '~/work'],
    ['/Users/Shared/work', '/Users/me', '/Users/Shared/work'],
    ['/Users/alex/work', '/Users/me', '/Users/alex/work'],
    ['/Users/meg/work', '/Users/me', '/Users/meg/work'],
    ['/opt/work', '/Users/me', '/opt/work'],
    ['/', '/Users/me', '/'],
    ['/Users/me/work', null, '/Users/me/work'],
    ['/Users/me/work', '/', '/Users/me/work']
  ])('shows %s with the home folder %s as %s', (pathname, homePath, shown) => {
    expect(tildify(pathname, homePath)).toBe(shown);
  });

  it('matches the home folder in any letter case on Windows, and no other account', () => {
    platformUtils.isWindowsOS.mockReturnValue(true);

    expect(tildify('C:\\Users\\Me\\work', 'c:\\users\\me')).toBe('~/work');
    expect(tildify('C:\\Users\\Public\\work', 'C:\\Users\\Me')).toBe('C:/Users/Public/work');
  });
});
