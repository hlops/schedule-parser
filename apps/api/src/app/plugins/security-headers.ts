import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/**
 * Минимальные защитные заголовки для API.
 *
 * API отдаёт преимущественно JSON и картинки, поэтому здесь нет смысла
 * в полноценном CSP — но запрет MIME-sniffing и встраивания во фрейм
 * защищает от части атак на браузер клиента.
 */
export default fp(async function(fastify: FastifyInstance) {
  fastify.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    return payload;
  });
});
