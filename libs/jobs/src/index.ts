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
import { extractParsedSchedule } from '@schedule-parser/gemini';

/**
 * Функция процессинга картинки, стартующая цепочку джобов.
 *
 * @param fileName - Имя файла.
 */
// Защита от гонки: два параллельных запроса на одну картинку не должны
// создать две check-джобы (проверка в БД и запись в неё не атомарны).
const filesBeingRegistered = new Set<string>();

/** Повторная регистрация файла — не ошибка сервера, а идемпотентный ответ. */
export class JobAlreadyExistsError extends Error {
  constructor(fileName: string) {
    super(`Job ${fileName} already exists.`);
    this.name = 'JobAlreadyExistsError';
  }
}

export async function processImage(fileName: string): Promise<void> {
  if (filesBeingRegistered.has(fileName)) {
    throw new JobAlreadyExistsError(fileName);
  }

  filesBeingRegistered.add(fileName);

  try {
    const db = await getDb();

    if (Object.values(db.data.jobs).some((job) => job.fileName === fileName)) {
      throw new JobAlreadyExistsError(fileName);
    }

    await saveJobs(createCheckJob(fileName));
  } finally {
    filesBeingRegistered.delete(fileName);
  }
}

/**
 * Создаёт schedule-джобу из уже успешно распознанного parse-джоба.
 * Не обращается к Gemini: расписание берётся из сохранённого ответа.
 */
export async function createScheduleFromParseJob(job: ParseJobDto): Promise<string> {
  const parsed = extractParsedSchedule(job.response);

  if (!parsed) {
    throw new Error('В результатах парсинга нет валидного расписания');
  }

  const scheduleJob = createScheduleJob(job, parsed);
  await saveJobs(scheduleJob);

  return scheduleJob.id;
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
      return [createParseJob(job)];
    case 'parse':
      return [createScheduleJob(job, result as ParsedScheduleDto)];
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

const processReadyJob = async (job: Job) => {
  if (job.status !== 'processing') {
    job.status = 'processing';
    await saveJobs(job);
  }

  try {
    const result = await processJob(job);
    if (result) {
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
};

let isFirstIteration = true;

/** Обрабатывает все задачи, готовые к запуску (status: 'new' и startAt <= now) */
export const processJobs = async (): Promise<void> => {
    const now = Date.now();
    const permittedStates = isFirstIteration ? ['new', 'processing', 'pending'] : ['new', 'pending'];
    isFirstIteration = false;
    const readyJobs = Object.values((await getDb()).data.jobs).filter(job => permittedStates.includes(job.status) && job.startAt <= now);

    for (const job of readyJobs) {
    // не дожидаемся завершения джобов
    processReadyJob(job).catch(console.error);
  }
};

export { restartJob } from './job';
export { cleanupOldData, DATA_RETENTION_MS } from './cleanup';
export type { CleanupOptions, CleanupResult } from './cleanup';
