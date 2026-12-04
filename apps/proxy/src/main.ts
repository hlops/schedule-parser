import Fastify from 'fastify';
import { ProxyAgent } from 'undici';
import { app } from './app/app';
import { loadEnv } from './env';
import { parseVlessUrl } from './vless/config';
import { startConnectProxy } from './vless/connect-proxy';

loadEnv();

const host = process.env.HOST ?? 'localhost';
const port = process.env.PORT ? Number(process.env.PORT) : 3002;
const vlessUrl = process.env.VLESS_URL;
const upstreamUrl =
  process.env.GEMINI_UPSTREAM_URL ??
  'https://generativelanguage.googleapis.com';

async function main(): Promise<void> {
  if (!vlessUrl) {
    throw new Error('VLESS_URL не задан. Добавьте его в .env или окружение.');
  }

  const vlessConfig = parseVlessUrl(vlessUrl);
  const connectProxy = await startConnectProxy(vlessConfig);
  const dispatcher = new ProxyAgent({
    uri: connectProxy.url,
    // Node 22 + OpenSSL fails with "bad record mac" on Gemini's TLS 1.3
    // post-handshake messages. TLS 1.2 is supported by the API and is stable
    // through the VLESS tunnel.
    requestTls: { maxVersion: 'TLSv1.2' },
  });

  const server = Fastify({
    logger: true,
    bodyLimit: 30 * 1024 * 1024,
  });

  server.register(app, {
    upstreamUrl,
    dispatcher,
  });

  await server.listen({ port, host });
  console.log(`[ ready ] http://${host}:${port} -> ${upstreamUrl} via VLESS`);

  const shutdown = async (signal: string) => {
    server.log.info(`Получен ${signal}, завершаю работу...`);
    await dispatcher.close();
    await server.close();
    await connectProxy.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
