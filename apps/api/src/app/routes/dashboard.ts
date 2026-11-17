import type { FastifyInstance } from 'fastify';
import { getDb, ParseJob } from '@schedule-parser/db';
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
      jobs: db.data.jobs.reduce((acc, job) => {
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

    const models = db.data.jobs.filter(({ type }) => type === 'parse').reduce((acc, job: ParseJob) => {
      const model = job.model;

      if (model) {
        if (!acc[model]) {
          acc[model] = { count: 0, errors: 0, tokens: { total: 0, max: 0 } };
        }

        const value = acc[model];
        const totalTokenCount = job?.response?.usageMetadata?.totalTokenCount;

        value.count++;
        if (job.status === 'error') {
          value.errors++;
        }

        if (totalTokenCount) {
          value.tokens.total += totalTokenCount;
          value.tokens.min = Math.min(value.tokens.min ?? totalTokenCount, totalTokenCount);
          value.tokens.max = Math.max(value.tokens.max, totalTokenCount);
        }
      }

      return acc;
    }, {});


    return { jobs, models };
  });
}
