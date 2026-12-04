import { describe, expect, it } from 'vitest';
import { parseAuthority } from './connect-proxy';

describe('parseAuthority', () => {
  it('разбирает домен и порт', () => {
    expect(parseAuthority('generativelanguage.googleapis.com:443')).toEqual({
      host: 'generativelanguage.googleapis.com',
      port: 443,
    });
  });

  it('разбирает IPv6 в квадратных скобках', () => {
    expect(parseAuthority('[::1]:8443')).toEqual({
      host: '::1',
      port: 8443,
    });
  });

  it('по умолчанию использует порт 443', () => {
    expect(parseAuthority('example.com')).toEqual({
      host: 'example.com',
      port: 443,
    });
  });

  it('отклоняет пустой или некорректный authority', () => {
    expect(() => parseAuthority('')).toThrow();
    expect(() => parseAuthority('example.com:0')).toThrow();
    expect(() => parseAuthority('example.com:not-a-port')).toThrow();
  });
});
