import { CalendarEventDto } from '@schedule-parser/shared';
import { haFetch } from './config';

export const createEvent = async (
  entityId: string,
  event: CalendarEventDto
): Promise<void> => {
  const payload = {
    entity_id: entityId,
    summary: event.summary,
    // HA требует либо пару start_date_time/end_date_time, либо пару start_date/end_date
    start_date_time: event.start_date_time,
    end_date_time: event.end_date_time,
    ...(event.location && { location: event.location }),
    ...(event.description && { description: event.description })
  };

  const res = await haFetch('/api/services/calendar/create_event', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `HA calendar create failed: ${res.status} ${res.statusText} — ${text}`
    );
  }
};

export const redrawScript = async (): Promise<void> => {
  const payload = {
    'entity_id': 'script.esl_update_display',
    'variables': {
      'user': 'dima'
    }
  };

  const res = await haFetch('/api/services/script/turn_on', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `HA esl_update_display failed: ${res.status} ${res.statusText} — ${text}`
    );
  }
};
