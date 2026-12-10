import type { FastifyInstance } from 'fastify';
import { getDb } from '@schedule-parser/db';
import {
  addJobsToStatistics,
  createStatistics,
  getOrCreateStatistics,
  mergeStatistics
} from '@schedule-parser/shared';
import { Type } from '@sinclair/typebox';

export default async function(fastify: FastifyInstance) {
  fastify.get('/api/dashboard', {
    schema: {
      description: 'returns models statistic',
      tags: ['models', 'statistics'],
      summary: 'statistic of models usage',
      response: {
        200: Type.Any()
      }
    }
  }, async () => {
    const db = await getDb();

    // Статистика считается по текущим джобам плюс накопленный снимок
    // удалённых джобов, чтобы очистка не «обнуляла» дашборд.
    const statistics = createStatistics();
    addJobsToStatistics(statistics, Object.values(db.data.jobs));
    mergeStatistics(statistics, getOrCreateStatistics(db.data));

    return {
      jobs: { jobs: statistics.jobs },
      models: statistics.models
    };
  });
}
