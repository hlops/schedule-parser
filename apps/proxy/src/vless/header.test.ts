import { describe, expect, it } from 'vitest';
import { buildVlessRequestHeader, encodeAddress } from './header';

const UUID = '00000000-0000-0000-0000-000000000001';

describe('VLESS header', () => {
  it('кодирует домен', () => {
    expect(encodeAddress('example.com').toString('hex')).toBe(
      '020b6578616d706c652e636f6d'
    );
  });

  it('кодирует IPv4', () => {
    expect(encodeAddress('127.0.0.1').toString('hex')).toBe('017f000001');
  });

  it('кодирует IPv6', () => {
    expect(encodeAddress('::1').toString('hex')).toBe(
      '0300000000000000000000000000000001'
    );
  });

  it('кодирует IPv4-mapped IPv6', () => {
    expect(encodeAddress('::ffff:127.0.0.1').toString('hex')).toBe(
      '0300000000000000000000ffff7f000001'
    );
  });

  it('собирает заголовок VLESS TCP-запроса', () => {
    const header = buildVlessRequestHeader(UUID, 'example.com', 443);

    expect(header.toString('hex')).toBe(
      '00' +
        '00000000000000000000000000000001' +
        '00' +
        '01' +
        '01bb' +
        '02' +
        '0b' +
        '6578616d706c652e636f6d'
    );
  });

  it('отклоняет некорректный порт', () => {
    expect(() => buildVlessRequestHeader(UUID, 'example.com', 0)).toThrow(
      /порт/
    );
  });
});
