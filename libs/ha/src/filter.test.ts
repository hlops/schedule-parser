import { describe, expect, it } from 'vitest';
import { CalendarEventDto } from '@schedule-parser/shared';
import { excludeExistingEvents } from './filter';

const event = (overrides: Partial<CalendarEventDto> = {}): CalendarEventDto => ({
  summary: 'Математика',
  start_date_time: '2026-09-29T08:30:00',
  end_date_time: '2026-09-29T09:10:00',
  ...overrides
});

describe('excludeExistingEvents', () => {
  it('убирает точные дубликаты (summary + начало + конец)', () => {
    const existing = [event()];
    const toCreate = [event(), event({ summary: 'Физика' })];

    expect(excludeExistingEvents(toCreate, existing)).toEqual([
      event({ summary: 'Физика' })
    ]);
  });

  it('не считает дубликатом урок с тем же временем, но в другой день', () => {
    const existing = [event()];
    const nextDay = event({
      start_date_time: '2026-09-30T08:30:00',
      end_date_time: '2026-09-30T09:10:00'
    });

    expect(excludeExistingEvents([nextDay], existing)).toEqual([nextDay]);
  });

  it('не считает дубликатом урок с тем же временем, но другим названием', () => {
    const existing = [event()];
    const otherSubject = event({ summary: 'Физика' });

    expect(excludeExistingEvents([otherSubject], existing)).toEqual([otherSubject]);
  });

  it('сравнивает summary без учёта пробелов по краям', () => {
    const existing = [event({ summary: 'Математика' })];
    const toCreate = [event({ summary: '  Математика  ' })];

    expect(excludeExistingEvents(toCreate, existing)).toEqual([]);
  });

  it('пустой список существующих событий пропускает всё', () => {
    const toCreate = [event(), event({ summary: 'Физика' })];

    expect(excludeExistingEvents(toCreate, [])).toEqual(toCreate);
  });
});
