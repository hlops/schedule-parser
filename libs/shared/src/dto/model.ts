/** Статистика по токенам одной модели (только по успешным обращениям). */
export interface ModelTokenStatsDto {
  /** Минимальное количество токенов; null, если нет данных. */
  min: number | null;
  /** Максимальное количество токенов; null, если нет данных. */
  max: number | null;
  /** Суммарное количество токенов. */
  total: number;
}

/** Статистика использования одной модели. */
export interface ModelStatisticsDto {
  /** Количество обращений. */
  count: number;
  /** Количество ошибок. */
  errors: number;
  /** Токены только по успешным обращениям (count - errors). */
  tokens: ModelTokenStatsDto;
}

export type ModelsStatisticsDto = Record<string, ModelStatisticsDto>;

/** Ответ эндпоинта /api/dashboard. */
export interface DashboardDto {
  /** Статистика джобов: по типам [успешно, ошибки]. */
  jobs: { jobs: Record<string, [number, number]> };
  /** Статистика моделей. */
  models: ModelsStatisticsDto;
}
