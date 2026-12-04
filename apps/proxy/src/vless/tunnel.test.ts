import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import type { VlessConfig } from './config';
import { createVlessTunnel } from './tunnel';

const UUID = 'b2d7779c-9b57-5fa8-afd6-322c30e71135';

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => server.close(() => resolve()))
    )
  );
});

function parseHeaderLength(buffer: Buffer): number | null {
  if (buffer.length < 19) {
    return null;
  }

  const addonsLength = buffer[17];
  const commandOffset = 19 + addonsLength;

  if (buffer.length < commandOffset + 4) {
    return null;
  }

  const addressType = buffer[commandOffset + 2];
  let offset = commandOffset + 3;

  if (addressType === 1) {
    return buffer.length >= offset + 4 ? offset + 4 : null;
  }

  if (addressType === 3) {
    return buffer.length >= offset + 16 ? offset + 16 : null;
  }

  if (addressType === 2) {
    if (buffer.length < offset + 1) {
      return null;
    }
    const domainLength = buffer[offset];
    offset += 1 + domainLength;
    return buffer.length >= offset ? offset : null;
  }

  throw new Error(`Unexpected VLESS address type: ${addressType}`);
}

async function startFakeVlessServer(): Promise<number> {
  const server = createServer();
  const websocketServer = new WebSocketServer({ server, path: '/test' });

  websocketServer.on('connection', (websocket) => {
    let buffer = Buffer.alloc(0);
    let headerRead = false;

    websocket.on('message', (data) => {
      buffer = Buffer.concat([buffer, data as Buffer]);

      if (!headerRead) {
        const headerLength = parseHeaderLength(buffer);
        if (headerLength === null) {
          return;
        }

        buffer = buffer.subarray(headerLength);
        websocket.send(Buffer.from([0, 0]));
        headerRead = true;
      }

      if (buffer.length > 0) {
        websocket.send(buffer);
        buffer = Buffer.alloc(0);
      }
    });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  servers.push(server);

  return (server.address() as AddressInfo).port;
}

function createConfig(port: number): VlessConfig {
  return {
    uuid: UUID,
    address: '127.0.0.1',
    port,
    transport: 'ws',
    security: 'none',
    host: '127.0.0.1',
    sni: '',
    path: '/test',
    allowInsecure: false,
    alpn: [],
  };
}

describe('createVlessTunnel', () => {
  it('устанавливает WebSocket-туннель и передаёт данные после заголовка', async () => {
    const port = await startFakeVlessServer();
    const tunnel = await createVlessTunnel(
      createConfig(port),
      'example.com',
      443
    );

    try {
      const dataPromise = once(tunnel, 'data');
      tunnel.write('ping');
      const [data] = await dataPromise;
      expect(data.toString()).toBe('ping');
    } finally {
      tunnel.destroy();
    }
  });
});
