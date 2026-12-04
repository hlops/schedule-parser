import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import type { VlessConfig } from './config';
import { createVlessTunnel } from './tunnel';

export interface ConnectProxy {
  /** Local URL that accepts HTTP CONNECT requests. */
  url: string;
  close(): Promise<void>;
}

export type TunnelFactory = (host: string, port: number) => Promise<Duplex>;

/**
 * Starts a small loopback HTTP proxy that tunnels every CONNECT request through
 * VLESS. `undici`'s ProxyAgent can then be pointed at this URL, which keeps the
 * VLESS implementation independent from HTTP/TLS handling.
 */
export async function startConnectProxy(
  config: VlessConfig,
  createTunnel: TunnelFactory = (host, port) =>
    createVlessTunnel(config, host, port)
): Promise<ConnectProxy> {
  const server: Server = createServer((_request, response) => {
    response.writeHead(405, { 'content-type': 'text/plain' });
    response.end('CONNECT only');
  });

  server.on('connect', (request, clientSocket, head) => {
    clientSocket.on('error', () => {
      // The other side may already be gone; nothing useful to do here.
    });

    let target: { host: string; port: number };
    try {
      target = parseAuthority(request.url ?? '');
    } catch {
      clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }

    void (async () => {
      let tunnel: Duplex;
      try {
        tunnel = await createTunnel(target.host, target.port);
      } catch {
        clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        return;
      }

      if (clientSocket.destroyed) {
        tunnel.destroy();
        return;
      }

      if (head.length > 0) {
        tunnel.write(head);
      }

      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      (clientSocket as Socket).setNoDelay(true);

      tunnel.on('error', () => clientSocket.destroy());
      clientSocket.on('error', () => tunnel.destroy());
      tunnel.on('end', () => clientSocket.end());
      clientSocket.on('end', () => tunnel.end());

      tunnel.pipe(clientSocket);
      clientSocket.pipe(tunnel);
    })();
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, '127.0.0.1');
  });

  const address = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export function parseAuthority(authority: string): {
  host: string;
  port: number;
} {
  if (!authority) {
    throw new Error('Пустой CONNECT authority');
  }

  let host: string;
  let portText: string;

  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end === -1) {
      throw new Error('Некорректный CONNECT authority');
    }
    host = authority.slice(1, end);
    const rest = authority.slice(end + 1);
    if (!rest.startsWith(':')) {
      throw new Error('В CONNECT authority отсутствует порт');
    }
    portText = rest.slice(1);
  } else {
    const separator = authority.lastIndexOf(':');
    if (separator === -1) {
      host = authority;
      portText = '443';
    } else {
      host = authority.slice(0, separator);
      portText = authority.slice(separator + 1);
    }
  }

  const port = Number(portText);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Некорректный CONNECT authority');
  }

  return { host, port };
}
