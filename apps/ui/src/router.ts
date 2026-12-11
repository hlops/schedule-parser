import { createRouter } from 'sv-router';
import DashboardView from './views/DashboardView.svelte';
import JobView from './views/JobView.svelte';
import ImagesView from './views/ImagesView.svelte';
import JobsView from './views/JobsView.svelte';
import NotFoundView from './views/NotFoundView.svelte';
import { DEFAULT_TAB } from './tabs';

/**
 * Единственная точка объявления маршрутов приложения.
 *
 * `createRouter` возвращает API навигации:
 * - `p(path, options)` — собрать URL (подставляет параметры и search-строку);
 * - `navigate(path, options)` — перейти программно;
 * - `route` — текущее состояние URL (`pathname`, `search`, `hash`, `params`).
 *
 * Значения ключей должны совпадать с `path` вкладок из `tabs.ts`.
 */
export const { p, navigate, route } = createRouter({
  hooks: {
    beforeLoad({ pathname }) {
      if (pathname === '/') {
        throw navigate(`/${DEFAULT_TAB}`, { replace: true });
      }
    }
  },
  '/dashboard': DashboardView,
  '/images': ImagesView,
  '/job': JobView,
  '/jobs': JobsView,
  // Заглушка для всех остальных адресов
  '*': NotFoundView
});
