/**
 * Табы приложения — единый источник списка, меток и путей.
 */
export const TABS = [
  { id: 'dashboard', label: 'Дашборд', path: '/dashboard' },
  { id: 'uploads', label: 'Загрузки', path: '/uploads' },
  { id: 'jobs', label: 'Джобы', path: '/jobs' }
] as const;

/** Вкладка по умолчанию — на её путь редиректит корень `/` */
export const DEFAULT_TAB: (typeof TABS)[number]['id'] = 'dashboard';
