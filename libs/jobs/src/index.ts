import { getDb, Job } from '@schedule-parser/db';
import { createCheckJob, processCheckJob } from './checks';
import {
  CalendarJobDto,
  CheckJobDto,
  MAX_PARSE_ATTEMPTS,
  ParsedScheduleDto,
  ParseJobDto,
  ScheduleJobDto
} from '@schedule-parser/shared';
import { createParseJob, processParseJob } from './parse';
import { createChainedUploadJob, createScheduleJob, processScheduleJob } from './schedule';
import { processUploadJob } from './upload';
import { restartJob, saveJobs } from './job';

/**
 * Функция процессинга картинки, стартующая цепочку джобов.
 *
 * @param fileName - Имя файла.
 */
export async function processImage(fileName: string): Promise<void> {
  const db = await getDb();

  if (Object.values(db.data.jobs).some((job) => job.fileName === fileName)) {
    throw new Error(`Job ${fileName} already exists.`);
  }
  await saveJobs(createCheckJob(fileName));
}

const processJob = (job: Job) => {
  switch (job.type) {
    case 'check':
      return processCheckJob(job as CheckJobDto);
    case 'parse':
      return processParseJob(job as ParseJobDto);
    case 'schedule':
      return processScheduleJob(job as ScheduleJobDto);
    case 'upload':
      return processUploadJob(job as CalendarJobDto);
  }
};

const createChainedJob = (job: Job, result: boolean | ParsedScheduleDto) => {
  console.debug('create chained job from', JSON.stringify(job, undefined, 2));
  switch (job.type) {
    case 'check':
      return [createParseJob(job.fileName)];
    case 'parse':
      return [createScheduleJob(job.fileName, result as ParsedScheduleDto)];
    case 'schedule':
      return createChainedUploadJob(job as ScheduleJobDto);
  }
  return [];
};

const restartErrorJob = async (job: Job) => {
  console.debug('restart error job', JSON.stringify(job, undefined, 2));
  if (job.type === 'parse') {
    if ((job as ParseJobDto).parseAttempt < MAX_PARSE_ATTEMPTS) {
      // повторить
      await restartJob(job);
    }
  }
};

let isFirstIteration = true;

/** Обрабатывает все задачи, готовые к запуску (status: 'new' и startAt <= now) */
export const processJobs = async (): Promise<void> => {
  const now = Date.now();
  const permittedStates = isFirstIteration ? ['new', 'processing', 'pending'] : ['new', 'pending'];
  isFirstIteration = false;
  const readyJobs = Object.values((await getDb()).data.jobs).filter(job => permittedStates.includes(job.status) && job.startAt <= now);

  for (let i = 0; i < readyJobs.length; i++) {
    const job = readyJobs[i];
    if (job.status !== 'processing') {
      job.status = 'processing';
      await saveJobs(job);
    }

    try {
      const result = await processJob(job);
      if (result) {
        console.debug('processed ok');

        job.status = 'done';
        job.finishedAt = Date.now();
        await saveJobs(job, ...createChainedJob(job, result));
      } else {
        job.status = 'pending';
        await saveJobs(job);
      }
    } catch (err) {
      job.finishedAt = Date.now();
      job.status = 'error';
      job.error = err instanceof Error ? err.message : String(err);
      await saveJobs(job);
    }

    if (job.status === 'error') {
      await restartErrorJob(job);
    }
  }
};

export { restartJob } from './job';
