import { PageDto } from '@schedule-parser/shared';

const DEFAULT_PAGE_SIZE = 20;

/**
 * Возвращает страницу выборки. Схема помечает `from`/`pageSize` опциональными,
 * поэтому здесь подставляем безопасные значения на случай прямого вызова.
 */
export const getPage = <T>(entities: T[], from = 0, pageSize = DEFAULT_PAGE_SIZE): PageDto<T> => {
  const offset = Number.isFinite(from) && from >= 0 ? Math.trunc(from) : 0;
  const limit = Number.isFinite(pageSize) && pageSize > 0 ? Math.trunc(pageSize) : DEFAULT_PAGE_SIZE;

  return {
    pages: entities.slice(offset, offset + limit),
    total: entities.length,
  };
};
