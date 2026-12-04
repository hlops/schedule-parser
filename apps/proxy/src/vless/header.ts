import { isIP } from 'node:net';
import { uuidToBuffer } from './uuid';

const VLESS_VERSION = 0;
const VLESS_CMD_TCP = 1;
const VLESS_ADDR_IPV4 = 1;
const VLESS_ADDR_DOMAIN = 2;
const VLESS_ADDR_IPV6 = 3;

function ipv4ToBuffer(address: string): Buffer {
  const parts = address.split('.').map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    throw new Error(`Некорректный IPv4-адрес: ${address}`);
  }
  return Buffer.from(parts);
}

function ipv6ToBuffer(address: string): Buffer {
  let value = address;
  const zoneIndex = value.indexOf('%');
  if (zoneIndex !== -1) {
    value = value.slice(0, zoneIndex);
  }

  // Support IPv4-mapped addresses such as ::ffff:127.0.0.1.
  const lastColon = value.lastIndexOf(':');
  const maybeIpv4 = value.slice(lastColon + 1);
  if (maybeIpv4.includes('.')) {
    const ipv4 = ipv4ToBuffer(maybeIpv4);
    value = `${value.slice(0, lastColon + 1)}${ipv4
      .readUInt16BE(0)
      .toString(16)}:${ipv4.readUInt16BE(2).toString(16)}`;
  }

  const halves = value.split('::');
  if (halves.length > 2) {
    throw new Error(`Некорректный IPv6-адрес: ${address}`);
  }

  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;

  if (halves.length === 1 ? head.length !== 8 : missing < 1) {
    throw new Error(`Некорректный IPv6-адрес: ${address}`);
  }

  const groups = [
    ...head,
    ...Array<string>(halves.length === 2 ? missing : 0).fill('0'),
    ...tail,
  ];

  if (groups.length !== 8) {
    throw new Error(`Некорректный IPv6-адрес: ${address}`);
  }

  const buffer = Buffer.alloc(16);
  groups.forEach((group, index) => {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) {
      throw new Error(`Некорректный IPv6-адрес: ${address}`);
    }
    buffer.writeUInt16BE(Number.parseInt(group, 16), index * 2);
  });

  return buffer;
}

export function encodeAddress(host: string): Buffer {
  const ipVersion = isIP(host);

  if (ipVersion === 4) {
    return Buffer.concat([Buffer.from([VLESS_ADDR_IPV4]), ipv4ToBuffer(host)]);
  }

  if (ipVersion === 6) {
    return Buffer.concat([Buffer.from([VLESS_ADDR_IPV6]), ipv6ToBuffer(host)]);
  }

  const domain = Buffer.from(host, 'utf8');
  if (domain.length === 0 || domain.length > 255) {
    throw new Error(`Некорректное доменное имя для VLESS: ${host}`);
  }

  return Buffer.concat([
    Buffer.from([VLESS_ADDR_DOMAIN, domain.length]),
    domain,
  ]);
}

/**
 * Builds the VLESS request header for a TCP command:
 * version | uuid (16) | addons length | command | port (2) | address type | address
 */
export function buildVlessRequestHeader(
  uuid: string,
  host: string,
  port: number
): Buffer {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Некорректный порт для VLESS: ${port}`);
  }

  const uuidBuffer = uuidToBuffer(uuid);
  const address = encodeAddress(host);

  const header = Buffer.alloc(
    1 + uuidBuffer.length + 1 + 1 + 2 + address.length
  );
  let offset = 0;

  header[offset++] = VLESS_VERSION;
  uuidBuffer.copy(header, offset);
  offset += uuidBuffer.length;
  header[offset++] = 0; // addons length
  header[offset++] = VLESS_CMD_TCP;
  header.writeUInt16BE(port, offset);
  offset += 2;
  address.copy(header, offset);

  return header;
}
