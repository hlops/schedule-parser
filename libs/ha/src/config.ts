const DEFAULT_HA_URL = 'http://192.168.31.210:8123';
const DEFAULT_TIMEOUT_MS = 15_000;

/** Базовый URL Home Assistant без завершающего слэша. */
export const getHaUrl = (): string =>
  (process.env['HA_URL'] || DEFAULT_HA_URL).replace(/\/+$/, '');

/** Токен Home Assistant. Без него запросы к HA бессмысленны — падаем сразу. */
export const getHaToken = (): string => {
  const token = process.env['HA_TOKEN']?.trim();

  if (!token) {
    throw new Error('HA_TOKEN не задан. Добавьте его в .env или окружение.');
  }

  return token;
};

/**
 * Запрос к Home Assistant с авторизацией и таймаутом.
 * Таймаут не даёт джобе навсегда зависнуть при недоступном HA.
 */
export const haFetch = (
  path: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}
): Promise<Response> =>
  fetch(`${getHaUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getHaToken()}`,
      ...init.headers
    },
    signal: init.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS)
  });
