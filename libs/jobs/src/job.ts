import { CalendarJobDto, JobDto, ParseJobDto } from '@schedule-parser/shared';
import humanId from 'human-id';
import { getDb, Job } from '@schedule-parser/db';

export const createJob = (fileName: string, type: JobDto['type'], startAt = Date.now()): JobDto =>
  ({
    id: humanId(),
    fileName,
    type,
    status: 'new',
    startAt
  });

export const restartJob = async (oldJob: JobDto): Promise<string> => {
  const newJob = { ...createJob(oldJob.fileName, oldJob.type) };
  if (newJob.type === 'parse') {
    (newJob as ParseJobDto).parseAttempt = (oldJob as ParseJobDto).parseAttempt + 1;
  } else if (newJob.type === 'upload') {
    (newJob as CalendarJobDto).date = (oldJob as CalendarJobDto).date;
    (newJob as CalendarJobDto).calendarId = (oldJob as CalendarJobDto).calendarId;
    (newJob as CalendarJobDto).events = [...(oldJob as CalendarJobDto).events];
  }

  await saveJobs(newJob);
  return newJob.id;
};

export const saveJobs = async (...jobs: Job[]) => {
  const db = await getDb();
  for (const job of jobs) {
    db.data.images.add(job.fileName);
    db.data.jobs[job.id] = job;
  }
  await db.write();
  console.log('db saved');
};
