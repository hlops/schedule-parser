import ky from 'ky';

/**
 * Базовый URL API.
 *
 * В браузере по умолчанию используется текущий origin (UI и API отдаются
 * через один nginx). В тестах jsdom `window.location.origin` даёт валидный
 * абсолютный URL — `ky` не умеет строить `Request` из относительного пути.
 */
export const apiBaseUrl = (
  import.meta.env.VITE_API_URL ?? window.location.origin
).replace(/\/+$/, '');

export const api = ky.create({ prefix: apiBaseUrl });
