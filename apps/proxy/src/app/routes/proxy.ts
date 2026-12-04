import type { FastifyInstance } from 'fastify';
import { Readable } from 'node:stream';
import {
  fetch as undiciFetch,
  type Dispatcher,
  type Response as UndiciResponse,
} from 'undici';

const DEFAULT_UPSTREAM_URL = 'https://generativelanguage.googleapis.com';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export type FetchLike = (
  input: URL,
  init: Parameters<typeof undiciFetch>[1] & { dispatcher?: Dispatcher }
) => Promise<UndiciResponse>;

export interface ProxyRouteOptions {
  upstreamUrl?: string;
  dispatcher?: Dispatcher;
  fetchImpl?: FetchLike;
}

/**
 * Forwards every incoming request to the Gemini API through the configured
 * dispatcher (a ProxyAgent that tunnels traffic through VLESS).
 */
export default async function proxyRoute(
  fastify: FastifyInstance,
  options: ProxyRouteOptions
): Promise<void> {
  const upstream = new URL(options.upstreamUrl ?? DEFAULT_UPSTREAM_URL);
  const doFetch: FetchLike = options.fetchImpl ?? undiciFetch;

  fastify.all('/*', async (request, reply) => {
    const target = buildTargetUrl(request.raw.url ?? '/', upstream);
    const body =
      request.body instanceof Buffer && request.body.length > 0
        ? request.body
        : undefined;

    let response: UndiciResponse;
    try {
      response = await doFetch(target, {
        method: request.method,
        headers: toUpstreamHeaders(request.headers),
        body,
        dispatcher: options.dispatcher,
        redirect: 'manual',
      });
    } catch (error) {
      request.log.error({ err: error }, 'Gemini upstream request failed');
      return reply.code(502).send({
        error: 'Bad Gateway',
        message: 'Не удалось подключиться к Gemini через VLESS',
      });
    }

    reply.code(response.status);

    for (const [name, value] of response.headers) {
      const lowerName = name.toLowerCase();
      if (
        HOP_BY_HOP_HEADERS.has(lowerName) ||
        lowerName === 'content-length' ||
        lowerName === 'content-encoding'
      ) {
        continue;
      }
      reply.header(name, value);
    }

    if (!response.body || request.method === 'HEAD') {
      return reply.send();
    }

    return reply.send(Readable.fromWeb(response.body as never));
  });
}

function toUpstreamHeaders(
  incoming: Record<string, string | string[] | undefined>
): Record<string, string> {
  const headers: Record<string, string> = {};

  for (const [name, value] of Object.entries(incoming)) {
    const lowerName = name.toLowerCase();

    if (
      value === undefined ||
      lowerName === 'host' ||
      lowerName === 'content-length' ||
      lowerName === 'accept-encoding' ||
      HOP_BY_HOP_HEADERS.has(lowerName)
    ) {
      continue;
    }

    headers[name] = Array.isArray(value) ? value.join(', ') : value;
  }

  // undici decompresses the response, so ask for an uncompressed body and
  // avoid forwarding stale content-encoding/content-length headers.
  headers['accept-encoding'] = 'identity';

  return headers;
}

/**
 * Builds the upstream URL from the request path only. An absolute-form request
 * target (`GET http://evil.example/ HTTP/1.1`) must not turn the proxy into an
 * open tunnel to arbitrary hosts.
 */
export function buildTargetUrl(requestUrl: string, upstream: URL): URL {
  const parsed = new URL(requestUrl, upstream.origin);
  const target = new URL(upstream.origin);
  const basePath = upstream.pathname.replace(/\/+$/, '');
  const requestPath = parsed.pathname.startsWith('/')
    ? parsed.pathname
    : `/${parsed.pathname}`;

  target.pathname = `${basePath}${requestPath}`;
  target.search = parsed.search;

  return target;
}
