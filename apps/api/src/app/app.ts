import * as path from 'path';
import type { FastifyInstance } from 'fastify';
import AutoLoad from '@fastify/autoload';
import { processJobs } from '@schedule-parser/jobs';

/* eslint-disable-next-line */
export interface AppOptions {
}

export async function app(fastify: FastifyInstance, opts: AppOptions) {
  // Place here your custom code!

  // Do not touch the following lines

  // This loads all plugins defined in plugins
  // those should be support plugins that are reused
  // through your application
  fastify.register(AutoLoad, {
    dir: path.join(__dirname, 'plugins'),
    options: { ...opts }
  });

  // This loads all plugins defined in routes
  // define your routes in one of these
  fastify.register(AutoLoad, {
    dir: path.join(__dirname, 'routes'),
    options: { ...opts }
  });

  // start
  const timer = setInterval(() => {
    processJobs().catch((error) => fastify.log.error({ err: error }, 'processJobs failed'));
  }, 2 * 1000);

  // Не оставляем таймер жить после закрытия приложения (важно для тестов и
  // корректного graceful shutdown).
  fastify.addHook('onClose', async () => {
    clearInterval(timer);
  });
}
