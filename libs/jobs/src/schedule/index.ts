import { CalendarJobDto, ClassScheduleDto, JobDto, ParsedScheduleDto, ScheduleJobDto } from '@schedule-parser/shared';
import { createJob } from '../job';
import dayjs from 'dayjs';
import { calendarInstances } from '../constants';
import { createUploadJob } from '../upload';

export const createScheduleJob = (job: JobDto, json: ParsedScheduleDto):
  ScheduleJobDto => ({
  ...createJob(job, 'schedule'),
  date: dayjs(json.date).valueOf(),
  classes: json.classes
});

export const processScheduleJob = async (_job: ScheduleJobDto): Promise<boolean> => {
  return true;
};

export const createChainedUploadJob = (job: ScheduleJobDto) => {
  const jobs: CalendarJobDto[] = [];

  // получаем список классов
  for (const clz of job.classes) {
    const { grade } = clz as ClassScheduleDto;
    const calendarInstance = calendarInstances.find((ci) => ci.grade === grade);
    if (calendarInstance) {
      jobs.push(createUploadJob(job, {
        calendarId: calendarInstance.id,
        date: job.date,
        events: clz.events
      }));
    }
  }

  return jobs;
};
