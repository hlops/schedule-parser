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

/** Запускает скрипт обновления BLE-карточки для указанного календаря. */
export const updateBleCard = async (calendarId: string): Promise<void> => {
  const res = await haFetch('/api/services/script/update_ble_card', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ calendar_id: calendarId })
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `HA script update_ble_card failed: ${res.status} ${res.statusText} — ${text}`
    );
  }
};
