import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvent, getEventsForDate, updateBleCard } from '@schedule-parser/ha';
import { CalendarEventDto } from '@schedule-parser/shared';
import { createUploadJob, processUploadJob } from './index';

vi.mock('@schedule-parser/ha', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@schedule-parser/ha')>()),
  getEventsForDate: vi.fn(),
  createEvent: vi.fn(),
  updateBleCard: vi.fn()
}));

const date = new Date('01-01-2026').getTime();

const event: CalendarEventDto = {
  summary: 'Математика',
  start_date_time: '2026-01-01T08:30:00',
  end_date_time: '2026-01-01T09:10:00'
};

const makeJob = (events: CalendarEventDto[]) =>
  createUploadJob({ id: 'parent-id', fileName: 'value-fileName' }, {
    date,
    events,
    calendarId: 'HA-Dima'
  });

describe('createUploadJob', () => {
  it('собирает джобу из переданных данных и полей базовой джобы', () => {
    expect(createUploadJob({ id: 'parent-id', fileName: 'value-fileName' }, {
      date,
      events: [],
      calendarId: 'value-calendar-id'
    })).toStrictEqual({
      id: expect.any(String),
      parent: 'parent-id',
      fileName: 'value-fileName',
      type: 'upload',
      status: 'new',
      date,
      events: [],
      calendarId: 'value-calendar-id',
      startAt: expect.any(Number)
    });
  });
});

describe('processUploadJob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getEventsForDate).mockResolvedValue([]);
  });

  it('после добавления событий обновляет BLE-карточку календаря', async () => {
    await processUploadJob(makeJob([event]));

    expect(createEvent).toHaveBeenCalledWith('calendar.dima', event);
    expect(updateBleCard).toHaveBeenCalledTimes(1);
    expect(updateBleCard).toHaveBeenCalledWith('calendar.dima');
  });

  it('не обновляет BLE-карточку, если события не добавлены', async () => {
    await processUploadJob(makeJob([]));

    expect(createEvent).not.toHaveBeenCalled();
    expect(updateBleCard).not.toHaveBeenCalled();
  });
});
