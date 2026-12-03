import type { FastifyInstance } from 'fastify';
import { getDb, ParseJob } from '@schedule-parser/db';
import type { ModelStatisticsDto, ModelsStatisticsDto } from '@schedule-parser/shared';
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

    const jobs = {
      jobs: Object.values(db.data.jobs).reduce((acc, job) => {
        if (!acc[job.type]) {
          acc[job.type] = [0, 0];
        }

        if (job.error) {
          acc[job.type][1]++;
        } else {
          acc[job.type][0]++;
        }

        return acc;
      }, {})
    };

    const models = Object.values(db.data.jobs).filter(({ type }) => type === 'parse').reduce((acc, job: ParseJob) => {
      const model = job.model;

      if (model) {
        if (!acc[model]) {
          acc[model] = {
            count: 0,
            errors: 0,
            tokens: { min: null, max: null, total: 0 }
          };
        }

        const value: ModelStatisticsDto = acc[model];
        const isSuccess = job.status === 'done';
        const isError = job.status === 'error';
        const totalTokenCount = job.response?.usageMetadata?.totalTokenCount;

        value.count++;
        if (isError) {
          value.errors++;
        }

        // Статистика по токенам считается только по успешным обращениям (count - errors)
        if (isSuccess && typeof totalTokenCount === 'number' && Number.isFinite(totalTokenCount)) {
          const tokens = value.tokens;
          tokens.total += totalTokenCount;
          tokens.min = tokens.min === null ? totalTokenCount : Math.min(tokens.min, totalTokenCount);
          tokens.max = tokens.max === null ? totalTokenCount : Math.max(tokens.max, totalTokenCount);
        }
      }

      return acc;
    }, {} as ModelsStatisticsDto);

    return { jobs, models };
  });
}
