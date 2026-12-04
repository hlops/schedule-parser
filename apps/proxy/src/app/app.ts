import * as path from 'path';
import type { FastifyInstance } from 'fastify';
import AutoLoad from '@fastify/autoload';
import type { Dispatcher } from 'undici';
import type { FetchLike } from './routes/proxy';

export interface AppOptions {
  upstreamUrl?: string;
  dispatcher?: Dispatcher;
  fetchImpl?: FetchLike;
}

export async function app(fastify: FastifyInstance, opts: AppOptions) {
  // The proxy must forward the original JSON body byte-for-byte, so keep every
  // request body as a raw Buffer instead of letting Fastify parse it.
  fastify.removeAllContentTypeParsers();
  fastify.addContentTypeParser(
    '*',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body)
  );

  // This loads all plugins defined in plugins
  // those should be support plugins that are reused
  // through your application
  fastify.register(AutoLoad, {
    dir: path.join(__dirname, 'plugins'),
    options: { ...opts },
  });

  // This loads all plugins defined in routes
  // define your routes in one of these
  fastify.register(AutoLoad, {
    dir: path.join(__dirname, 'routes'),
    options: { ...opts },
  });
}
