import { once } from 'node:events';
import net, { isIPv6, type Socket } from 'node:net';
import tls from 'node:tls';
import { Duplex, Transform, Writable } from 'node:stream';
import WebSocket, { createWebSocketStream } from 'ws';
import type { VlessConfig } from './config';
import { buildVlessRequestHeader } from './header';

const CONNECT_TIMEOUT_MS = 15_000;

/**
 * Opens a raw duplex stream to `host:port` through the configured VLESS server.
 *
 * The caller gets a stream that behaves like a normal TCP socket, so it can be
 * used for TLS and HTTP on top of it.
 *
 * The VLESS response header is stripped lazily on the readable side. We must
 * not wait for it before returning: some servers only answer after the first
 * payload byte (for example, a TLS ClientHello) arrives.
 *
 * The request header is coalesced with the first payload write. Xray does the
 * same, and some VLESS-over-WebSocket servers expect the header and the first
 * bytes in the same WebSocket frame.
 */
export async function createVlessTunnel(
  config: VlessConfig,
  host: string,
  port: number
): Promise<Duplex> {
  const transport = await openTransport(config);
  const requestHeader = buildVlessRequestHeader(config.uuid, host, port);

  return createVlessStream(transport, requestHeader);
}

async function openTransport(config: VlessConfig): Promise<Duplex> {
  return config.transport === 'ws'
    ? openWebSocketTransport(config)
    : openTcpTransport(config);
}

async function openWebSocketTransport(config: VlessConfig): Promise<Duplex> {
  const scheme = config.security === 'tls' ? 'wss' : 'ws';
  const host = isIPv6(config.address) ? `[${config.address}]` : config.address;
  const path = config.path.startsWith('/') ? config.path : `/${config.path}`;
  const url = `${scheme}://${host}:${config.port}${path}`;

  const options: WebSocket.ClientOptions & {
    servername?: string;
    ALPNProtocols?: string[];
  } = {
    headers: { Host: config.host },
    rejectUnauthorized: !config.allowInsecure,
    perMessageDeflate: false,
    handshakeTimeout: CONNECT_TIMEOUT_MS,
    followRedirects: false,
  };

  if (config.security === 'tls') {
    options.servername = config.sni;
  }

  if (config.alpn.length > 0) {
    options.ALPNProtocols = config.alpn;
  }

  const websocket = new WebSocket(url, options);
  await waitForWebSocketOpen(websocket);

  return createWebSocketStream(websocket);
}

async function openTcpTransport(config: VlessConfig): Promise<Duplex> {
  const socket: Socket =
    config.security === 'tls'
      ? tls.connect({
          host: config.address,
          port: config.port,
          servername: config.sni,
          rejectUnauthorized: !config.allowInsecure,
          ALPNProtocols: config.alpn.length > 0 ? config.alpn : undefined,
        })
      : net.connect({ host: config.address, port: config.port });

  socket.setNoDelay(true);
  socket.setTimeout(CONNECT_TIMEOUT_MS, () => {
    socket.destroy(new Error('Таймаут подключения к VLESS-серверу'));
  });

  await once(
    socket,
    config.security === 'tls' ? 'secureConnect' : 'connect'
  );
  socket.setTimeout(0);

  return socket;
}

function waitForWebSocketOpen(websocket: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      websocket.terminate();
      reject(new Error('Таймаут WebSocket-подключения к VLESS-серверу'));
    }, CONNECT_TIMEOUT_MS);

    const onOpen = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('VLESS-сервер закрыл WebSocket до установки туннеля'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      websocket.off('open', onOpen);
      websocket.off('error', onError);
      websocket.off('close', onClose);
    };

    websocket.once('open', onOpen);
    websocket.once('error', onError);
    websocket.once('close', onClose);
  });
}

function createVlessStream(
  transport: Duplex,
  requestHeader: Buffer
): Duplex {
  let headerBuffer = Buffer.alloc(0);
  let headerDone = false;
  let pendingRequestHeader: Buffer | null = requestHeader;

  const filter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (!headerDone) {
        headerBuffer = Buffer.concat([headerBuffer, chunk]);

        if (headerBuffer.length < 2) {
          callback();
          return;
        }

        const headerLength = 2 + headerBuffer[1];
        if (headerBuffer.length < headerLength) {
          callback();
          return;
        }

        if (headerBuffer[0] !== 0) {
          callback(
            new Error(
              `VLESS-сервер вернул неизвестную версию: ${headerBuffer[0]}`
            )
          );
          return;
        }

        headerDone = true;
        const payload = headerBuffer.subarray(headerLength);
        if (payload.length > 0) {
          this.push(payload);
        }
        headerBuffer = Buffer.alloc(0);
        callback();
        return;
      }

      callback(null, chunk);
    },
    flush(callback) {
      if (!headerDone) {
        callback(new Error('VLESS-соединение закрылось до получения заголовка'));
        return;
      }
      callback();
    },
  });

  const flushRequestHeader = (): void => {
    if (pendingRequestHeader) {
      transport.write(pendingRequestHeader);
      pendingRequestHeader = null;
    }
  };

  // Server-first protocols do not write anything immediately. Send the header
  // shortly after the tunnel is returned so they can still work.
  const headerTimer = setImmediate(flushRequestHeader);

  const writable = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      if (pendingRequestHeader) {
        const data = Buffer.concat([pendingRequestHeader, chunk]);
        pendingRequestHeader = null;
        clearImmediate(headerTimer);
        transport.write(data, callback);
        return;
      }

      transport.write(chunk, callback);
    },
    final(callback) {
      clearImmediate(headerTimer);
      flushRequestHeader();
      transport.end(callback);
    },
    destroy(error, callback) {
      clearImmediate(headerTimer);
      transport.destroy(error ?? undefined);
      callback(error);
    },
  });

  transport.on('error', (error) => filter.destroy(error));
  transport.pipe(filter);

  const duplex = Duplex.from({
    writable,
    readable: filter,
  });

  duplex.on('error', () => transport.destroy());
  duplex.on('close', () => transport.destroy());

  return duplex;
}
