import { uuidToBuffer } from './uuid';

export type VlessTransport = 'tcp' | 'ws';
export type VlessSecurity = 'none' | 'tls';

export interface VlessConfig {
  uuid: string;
  address: string;
  port: number;
  transport: VlessTransport;
  security: VlessSecurity;
  /** Host header for WebSocket (and TLS SNI fallback). */
  host: string;
  /** TLS SNI. */
  sni: string;
  /** WebSocket path, including its query string. */
  path: string;
  allowInsecure: boolean;
  alpn: string[];
}

const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on']);

/**
 * Parses a VLESS share link.
 *
 * Supported transports: `tcp` and `ws` (with or without TLS).
 * Other transports (grpc, h2, quic, reality, ...) are rejected explicitly
 * instead of silently producing a non-working tunnel.
 */
export function parseVlessUrl(raw: string): VlessConfig {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('VLESS_URL не является корректным URL');
  }

  if (url.protocol !== 'vless:') {
    throw new Error('VLESS_URL должен использовать схему vless://');
  }

  const uuid = decodeURIComponent(url.username);
  uuidToBuffer(uuid);

  const address = url.hostname.replace(/^\[|\]$/g, '');
  if (!address) {
    throw new Error('VLESS_URL не содержит адрес сервера');
  }

  const transport = (url.searchParams.get('type') ?? 'tcp').toLowerCase();
  if (transport !== 'tcp' && transport !== 'ws') {
    throw new Error(
      `Транспорт VLESS "${transport}" не поддерживается. Доступно: tcp, ws`
    );
  }

  const security = (url.searchParams.get('security') ?? 'none').toLowerCase();
  if (security !== 'none' && security !== 'tls') {
    throw new Error(
      `Тип безопасности VLESS "${security}" не поддерживается. Доступно: none, tls`
    );
  }

  const headerType = url.searchParams.get('headerType');
  if (headerType && headerType !== 'none') {
    throw new Error(
      `Тип заголовка VLESS "${headerType}" не поддерживается. Доступно: none`
    );
  }

  const encryption = url.searchParams.get('encryption');
  if (encryption && encryption !== 'none') {
    throw new Error(
      `Шифрование VLESS "${encryption}" не поддерживается. Доступно: none`
    );
  }

  const flow = url.searchParams.get('flow');
  if (flow) {
    throw new Error(`VLESS flow "${flow}" не поддерживается`);
  }

  const defaultPort = security === 'tls' ? 443 : 80;
  const port = url.port ? Number(url.port) : defaultPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('VLESS_URL содержит некорректный порт');
  }

  const host = url.searchParams.get('host') || address;
  const sni = url.searchParams.get('sni') || host;
  const path = url.searchParams.get('path') || '/';
  const allowInsecure = TRUE_VALUES.has(
    (
      url.searchParams.get('allowInsecure') ??
      url.searchParams.get('insecure') ??
      ''
    ).toLowerCase()
  );
  const alpn = (url.searchParams.get('alpn') ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  return {
    uuid,
    address,
    port,
    transport,
    security,
    host,
    sni,
    path,
    allowInsecure,
    alpn,
  };
}
