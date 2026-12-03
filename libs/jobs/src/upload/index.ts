import { CalendarJobDto, JobDto } from '@schedule-parser/shared';
import { createJob } from '../job';
import { createEvent, excludeExistingEvents, getEventsForDate } from '@schedule-parser/ha';
import { calendarInstances } from '../constants';

export const createUploadJob = (job: Pick<JobDto, 'id' | 'fileName'>, props: Pick<CalendarJobDto, 'date' | 'calendarId' | 'events'>): CalendarJobDto => ({
  ...props, ...createJob({
    ...job,
    type: 'upload'
  })
});

export const processUploadJob = async (job: CalendarJobDto): Promise<boolean> => {
  const calendarInstance = calendarInstances.find(({ id }) => id === job.calendarId);

  if (!calendarInstance) {
    throw new Error(`Calendar not found: ${job.calendarId}`);
  }

  const existingEvents = await getEventsForDate(calendarInstance.calendarId, job.date);

  for (const event of excludeExistingEvents(job.events ?? [], existingEvents)) {
    await createEvent(calendarInstance.calendarId, event);
  }

//    await redrawScript();

  return true;
};
