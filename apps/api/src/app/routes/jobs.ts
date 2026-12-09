import { getDb } from '@schedule-parser/db';
import { FastifyTypeBox } from '../types';
import { getPage } from '../utils/common';
import {
  AnyJobDtoSchema,
  JobDto,
  JobDtoSchema,
  JobsQueryDtoSchema,
  PageDtoSchema,
  PageQueryDtoSchema,
  ParseJobDto
} from '@schedule-parser/shared';
import { Type } from '@sinclair/typebox';
import { createScheduleFromParseJob, restartJob } from '@schedule-parser/jobs';
import { createFieldsFilter } from '../utils/filters';

export default async function(fastify: FastifyTypeBox) {
  fastify.get('/api/jobs/all', {
    schema: {
      description: 'returns a list of all the available',
      tags: ['jobs', 'list'],
      summary: 'get available jobs',
      querystring: JobsQueryDtoSchema,
      response: {
        200: PageDtoSchema(AnyJobDtoSchema)
      }
    }
  }, async request => {
    const { from, pageSize, fileName, status, type } = request.query;

    const db = await getDb();
    const reversed = Object.values(db.data.jobs).filter(createFieldsFilter({ fileName, status, type }, {fileName: 'like'})).reverse();
    return getPage(reversed, from, pageSize);
  });

  fastify.get('/api/jobs', {
    schema: {
      description: 'returns a list of all the available jobs grouped by filename',
      tags: ['jobs', 'list'],
      summary: 'get available jobs',
      querystring: PageQueryDtoSchema,
      response: {
        200: PageDtoSchema(Type.Array(JobDtoSchema))
      }
    }
  }, async request => {
    const { from, pageSize } = request.query;

    const db = await getDb();
    const groupedJobs = Object.values(db.data.jobs).reduce<Record<string, JobDto[]>>((acc, value) => {
      if (!acc[value.fileName]) {
        acc[value.fileName] = [];
      }
      acc[value.fileName].push(value);
      return acc;
    }, {});

    const result = Object.keys(groupedJobs).reverse().map(key => groupedJobs[key], []);

    return getPage(result, from, pageSize);
  });

  fastify.get('/api/job', {
    schema: {
      description: 'returns job by it\'s id',
      tags: ['jobs', 'list'],
      summary: 'get job',
      querystring: Type.Object({
        id: Type.String()
      }),
      response: {
        200: AnyJobDtoSchema,
        404: Type.Object({ message: Type.String() })
      }
    }
  }, async (request, response) => {
    const { id } = request.query;

    const db = await getDb();
    const job = Object.values(db.data.jobs).find(v => v.id === id);

    if (!job) {
      return response.status(404).send({ message: 'Job not found' });
    }

    return job;
  });

  fastify.put('/api/jobs/restart/:jobId', {
    schema: {
      description: 'restart job',
      params: Type.Object({
        jobId: Type.String()
      }),
      tags: ['dictionary', 'restart'],
      summary: 'restart job',
      response: {
        200: Type.String(),
        404: Type.Object({ message: Type.String() }),
        409: Type.Object({ message: Type.String() }),
        500: Type.Object({ message: Type.String() })
      }
    }
  }, async (request, response) => {
    const db = await getDb();
    const job = Object.values(db.data.jobs).find((job) => job.id === request.params.jobId);

    if (!job) {
      return response.status(404).send({ message: 'Not found' });
    }

    if (job.type !== 'upload' && job.status !== 'error') {
      return response.status(409).send({ message: 'Invalid job status' });
    }

    try {
      return await restartJob(job);
    } catch (e) {
      return response.status(500).send({ message: e instanceof Error ? e.message : String(e) });
    }
  });

  fastify.put('/api/jobs/createSchedule/:jobId', {
    schema: {
      description: 'create schedule job from a successfully parsed image',
      params: Type.Object({
        jobId: Type.String()
      }),
      tags: ['dictionary', 'restart'],
      summary: 'create schedule job',
      response: {
        200: Type.String(),
        400: Type.Object({ message: Type.String() }),
        404: Type.Object({ message: Type.String() }),
        409: Type.Object({ message: Type.String() })
      }
    }
  }, async (request, response) => {
    const db = await getDb();
    const job = Object.values(db.data.jobs).find(({ id }) => id === request.params.jobId);

    if (!job) {
      return response.status(404).send({ message: 'Not found' });
    }

    if (job.type !== 'parse' || job.status !== 'done') {
      return response.status(409).send({ message: 'Invalid job status' });
    }

    const existingSchedule = Object.values(db.data.jobs)
      .find(({ type, fileName }) => fileName === job.fileName && type === 'schedule');

    if (existingSchedule) {
      // Неудачную загрузку расписания можно перезапустить, успешную — нет.
      if (existingSchedule.status === 'error') {
        try {
          return await restartJob(existingSchedule);
        } catch (e) {
          return response.status(400).send({ message: e instanceof Error ? e.message : String(e) });
        }
      }

      return response.status(409).send({ message: 'Schedule already exists' });
    }

    try {
      return await createScheduleFromParseJob(job as ParseJobDto);
    } catch (e) {
      return response.status(400).send({ message: e instanceof Error ? e.message : String(e) });
    }
  });
}
