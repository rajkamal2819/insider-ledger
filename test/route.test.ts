// Console addresses: every matter and tab has its own path, and bad paths fall back to the matters list.
import { describe, expect, it } from 'vitest';
import { HOME, parseRoute, routePath } from '../src/frontend/route';

describe('console routes', () => {
  it('reads each kind of path', () => {
    expect(parseRoute('/')).toEqual(HOME);
    expect(parseRoute('/setup').top).toBe('setup');
    expect(parseRoute('/lab').top).toBe('lab');
    expect(parseRoute('/matter/m-1')).toEqual({ top: 'matters', matter: 'm-1', section: 'register' });
    expect(parseRoute('/matter/m-1/exposure').section).toBe('exposure');
  });

  it('round-trips every route', () => {
    for (const path of ['/', '/setup', '/lab', '/matter/m-1', '/matter/m-1/spread', '/matter/m-1/exposure', '/matter/m-1/record', '/matter/m-1/close']) {
      expect(routePath(parseRoute(path))).toBe(path);
    }
  });

  it('falls back safely on unknown or broken paths', () => {
    expect(parseRoute('/matter/m-1/nonsense').section).toBe('register');
    expect(parseRoute('/matter/%E0%A4%A')).toEqual(HOME);
    expect(parseRoute('/nowhere')).toEqual(HOME);
    expect(parseRoute('')).toEqual(HOME);
  });
});
