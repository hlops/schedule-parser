import {
  addJobToStatistics,
  CalendarJobDto,
  getOrCreateStatistics,
  JobDto,
  ParseJobDto
} from '@schedule-parser/shared';
import humanId from 'human-id';
import { getDb, Job } from '@schedule-parser/db';

export const createJob = (job: Pick<JobDto, 'fileName' | 'type'>, type?: JobDto['type'], startAt = Date.now()): JobDto =>
  ({
    id: humanId(),
    parent: (job as JobDto).id,
    fileName: job.fileName,
    type: type || job.type,
    status: 'new',
    startAt
  });

export const restartJob = async (oldJob: JobDto): Promise<string> => {
  const newJob = { ...createJob(oldJob) };
  if (newJob.type === 'parse') {
    (newJob as ParseJobDto).parseAttempt = ((oldJob as ParseJobDto).parseAttempt ?? 0) + 1;
  } else if (newJob.type === 'upload') {
    (newJob as CalendarJobDto).date = (oldJob as CalendarJobDto).date;
    (newJob as CalendarJobDto).calendarId = (oldJob as CalendarJobDto).calendarId;
    (newJob as CalendarJobDto).events = [...((oldJob as CalendarJobDto).events ?? [])];
  }

  await saveJobs(newJob);
  return newJob.id;
};

/**
 * lowdb пишет весь JSON-файл целиком. Параллельные `write()` могут
 * перезаписать более свежие данные устаревшим снимком, поэтому записи
 * выстраиваем в очередь и дожидаемся каждой.
 */
let writeQueue: Promise<unknown> = Promise.resolve();

export const saveJobs = async (...jobs: Job[]) => {
  const db = await getDb();
  let wasModified = false;

  for (const job of jobs) {
    if (JSON.stringify(job) !== JSON.stringify(db.data.jobs[job.id])) {
      wasModified = true;
    }
    db.data.jobs[job.id] = job;
  }

  if (wasModified) {
    const write = writeQueue.then(() => db.write());
    // Очередь не должна «отравляться» после ошибки одной записи.
    writeQueue = write.catch(() => undefined);
    await write;
  }
};

/**
 * Удаляет подходящие под предикат джобы и сериализует запись в БД.
 *
 * Перед удалением статистика джобов накапливается в `db.data.statistics`,
 * чтобы дашборд не терял данные об уже удалённых джобах.
 */
export const deleteJobs = async (
  predicate: (job: Job) => boolean,
  existingDb?: Awaited<ReturnType<typeof getDb>>
): Promise<string[]> => {
  const db = existingDb ?? await getDb();
  const statistics = getOrCreateStatistics(db.data);
  const deletedIds: string[] = [];

  for (const [id, job] of Object.entries(db.data.jobs)) {
    if (predicate(job)) {
      addJobToStatistics(statistics, job);
      delete db.data.jobs[id];
      deletedIds.push(id);
    }
  }

  if (deletedIds.length > 0) {
    const write = writeQueue.then(() => db.write());
    writeQueue = write.catch(() => undefined);
    await write;
  }

  return deletedIds;
};
