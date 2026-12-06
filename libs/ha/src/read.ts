import { CalendarEventDto } from '@schedule-parser/shared';
import dayjs from 'dayjs';
import { HaCalendarEvent } from './types';
import { haFetch } from './config';

export async function getEventsForDate(
  entityId: string,
  date: number
): Promise<CalendarEventDto[]> {
  // Границы дня: от 00:00 до 23:59:59
  const start = dayjs(date).startOf('day').toISOString();
  const end = dayjs(date).endOf('day').toISOString();
  const query = new URLSearchParams({ start, end });

  const res = await haFetch(
    `/api/calendars/${encodeURIComponent(entityId)}?${query.toString()}`,
    {
      headers: {
        'Content-Type': 'application/json'
      }
    }
  );

  if (!res.ok) {
    throw new Error(`HA calendar read failed: ${res.status} ${res.statusText}`);
  }

  const events: HaCalendarEvent[] = await res.json();

  // Преобразуем формат HA → наш CalendarEventDto
  return events.map((e) => ({
    summary: e.summary,
    // HA отдаёт "2026-09-29T08:30:00+07:00" — убираем таймзону
    start_date_time: (e.start.dateTime ?? e.start.date ?? '').slice(0, 19),
    end_date_time: (e.end.dateTime ?? e.end.date ?? '').slice(0, 19),
    location: e.location,
    description: e.description
  }));
}
