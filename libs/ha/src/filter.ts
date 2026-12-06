import type { CalendarEventDto } from '@schedule-parser/shared';

/**
 * Приводит дату-время к миллисекундам. Смещение таймзоны из ответа HA
 * отрезается в `read.ts`, поэтому обе сравниваемые стороны — локальное
 * время без зоны.
 */
function toComparableTimestamp(value: string): number {
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

/**
 * Ключ события для сравнения.
 * Нормализуем время: убираем возможные секунды и таймзону, приводим к одному формату.
 */
function makeEventKey(event: CalendarEventDto): string {
  return [
    event.summary.trim(),
    toComparableTimestamp(event.start_date_time),
    toComparableTimestamp(event.end_date_time)
  ].join('|');
}

/**
 * Убирает из списка событий те, что уже существуют в календаре.
 * Сравнение по summary + start_date_time + end_date_time.
 */
export const excludeExistingEvents = (
  toCreate: CalendarEventDto[],
  existing: CalendarEventDto[]
): CalendarEventDto[] => {
  // Строим Set ключей существующих событий для O(1) поиска
  const existingKeys = new Set(
    existing.map((e) => makeEventKey(e))
  );

  return toCreate.filter((e) => !existingKeys.has(makeEventKey(e)));
};
