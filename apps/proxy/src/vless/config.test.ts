import { describe, expect, it } from 'vitest';
import { parseVlessUrl } from './config';

const UUID = 'b2d7779c-9b57-5fa8-afd6-322c30e71135';

describe('parseVlessUrl', () => {
  it('разбирает VLESS URL с WebSocket и TLS', () => {
    const config = parseVlessUrl(
      `vless://${UUID}@in.example.com:443?security=tls&encryption=none&type=ws&host=relay.example.com&path=%2Fws%2Fsecret&sni=relay.example.com&fp=qq`
    );

    expect(config).toEqual({
      uuid: UUID,
      address: 'in.example.com',
      port: 443,
      transport: 'ws',
      security: 'tls',
      host: 'relay.example.com',
      sni: 'relay.example.com',
      path: '/ws/secret',
      allowInsecure: false,
      alpn: [],
    });
  });

  it('подставляет порт и путь по умолчанию', () => {
    const config = parseVlessUrl(`vless://${UUID}@example.com?security=tls`);

    expect(config.port).toBe(443);
    expect(config.transport).toBe('tcp');
    expect(config.path).toBe('/');
    expect(config.host).toBe('example.com');
    expect(config.sni).toBe('example.com');
  });

  it('читает allowInsecure, alpn и IPv6-адрес', () => {
    const config = parseVlessUrl(
      `vless://${UUID}@[::1]:8443?security=tls&type=tcp&allowInsecure=1&alpn=h2,http%2F1.1`
    );

    expect(config.address).toBe('::1');
    expect(config.port).toBe(8443);
    expect(config.allowInsecure).toBe(true);
    expect(config.alpn).toEqual(['h2', 'http/1.1']);
  });

  it('отклоняет неподдерживаемый транспорт', () => {
    expect(() =>
      parseVlessUrl(`vless://${UUID}@example.com:443?type=grpc`)
    ).toThrow(/не поддерживается/);
  });

  it('отклоняет неподдерживаемый flow и encryption', () => {
    expect(() =>
      parseVlessUrl(`vless://${UUID}@example.com:443?flow=xtls-rprx-vision`)
    ).toThrow(/flow/);
    expect(() =>
      parseVlessUrl(`vless://${UUID}@example.com:443?encryption=aes-128-gcm`)
    ).toThrow(/Шифрование/);
  });

  it('отклоняет некорректный UUID', () => {
    expect(() =>
      parseVlessUrl('vless://not-a-uuid@example.com:443')
    ).toThrow(/UUID/);
  });

  it('отклоняет не-vless схему', () => {
    expect(() => parseVlessUrl('https://example.com')).toThrow(/vless/);
  });
});
