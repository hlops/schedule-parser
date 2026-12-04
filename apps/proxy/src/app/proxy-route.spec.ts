import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { buildTargetUrl, type FetchLike } from './routes/proxy';

let server: FastifyInstance | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function createServer(fetchImpl: FetchLike): Promise<FastifyInstance> {
  server = Fastify();
  server.register(app, {
    upstreamUrl: 'https://generativelanguage.googleapis.com',
    fetchImpl,
  });
  await server.ready();
  return server;
}

describe('Gemini proxy route', () => {
  it('не позволяет абсолютному URL увести запрос на другой хост', () => {
    const target = buildTargetUrl(
      'http://evil.example/v1beta/models?alt=sse',
      new URL('https://generativelanguage.googleapis.com')
    );

    expect(target.toString()).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models?alt=sse'
    );
  });

  it('пересылает метод, путь, query, заголовки и тело в Gemini', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: {
          'content-type': 'application/json',
          'x-upstream': 'gemini',
        },
      }) as never;
    });
    const instance = await createServer(fetchImpl as unknown as FetchLike);

    const response = await instance.inject({
      method: 'POST',
      url: '/v1beta/models/gemini-test:generateContent?alt=sse',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': 'secret',
        connection: 'keep-alive',
      },
      payload: '{"contents":[]}',
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      URL,
      {
        method: string;
        headers: Record<string, string>;
        body: Buffer;
      },
    ];

    expect(url.toString()).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent?alt=sse'
    );
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'content-type': 'application/json',
      'x-goog-api-key': 'secret',
      'accept-encoding': 'identity',
    });
    expect(init.headers).not.toHaveProperty('host');
    expect(init.headers).not.toHaveProperty('connection');
    expect(Buffer.isBuffer(init.body)).toBe(true);
    expect(init.body.toString()).toBe('{"contents":[]}');

    expect(response.statusCode).toBe(201);
    expect(response.headers['x-upstream']).toBe('gemini');
    expect(response.json()).toEqual({ ok: true });
  });

  it('возвращает 502, если туннель до Gemini недоступен', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    const instance = await createServer(fetchImpl as unknown as FetchLike);

    const response = await instance.inject({
      method: 'POST',
      url: '/v1beta/models/gemini-test:generateContent',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ error: 'Bad Gateway' });
  });
});
