import type { JobDto, ParseJobDto } from './dto/jobs';
import type { ModelStatisticsDto, ModelsStatisticsDto } from './dto/statistics';

/** Джоба в объёме, необходимом для подсчёта статистики. */
export type StatisticsJob = JobDto & Partial<Pick<ParseJobDto, 'model' | 'response'>>;

/**
 * Накопленная статистика по удалённым джобам.
 *
 * Дашборд считает статистику по текущим джобам на лету, а этот снимок
 * позволяет не терять данные после очистки старых джобов.
 */
export interface Statistics {
  /** По типам джобов: [успешные, ошибки]. */
  jobs: Record<string, [number, number]>;
  /** Статистика использования моделей (только parse-джобы). */
  models: ModelsStatisticsDto;
}

export const createStatistics = (): Statistics => ({ jobs: {}, models: {} });

/**
 * Возвращает статистику из данных БД, создавая её при необходимости.
 * Нужна для совместимости с БД, созданными до появления поля `statistics`.
 */
export const getOrCreateStatistics = (data: { statistics?: Statistics | null }): Statistics => {
  if (!data.statistics) {
    data.statistics = createStatistics();
  }

  data.statistics.jobs ??= {};
  data.statistics.models ??= {};

  return data.statistics;
};

const getOrCreateModelStatistics = (statistics: Statistics, model: string): ModelStatisticsDto => {
  if (!statistics.models[model]) {
    statistics.models[model] = {
      count: 0,
      errors: 0,
      tokens: { min: null, max: null, total: 0 }
    };
  }

  return statistics.models[model];
};

/** Добавляет статистику одной джобы в накопленный снимок. */
export const addJobToStatistics = (statistics: Statistics, job: StatisticsJob): void => {
  const counts = statistics.jobs[job.type] ?? (statistics.jobs[job.type] = [0, 0]);

  if (job.error) {
    counts[1]++;
  } else {
    counts[0]++;
  }

  if (job.type !== 'parse') {
    return;
  }

  const { model, response, status } = job;

  if (!model) {
    return;
  }

  const value = getOrCreateModelStatistics(statistics, model);
  const isSuccess = status === 'done';
  const isError = status === 'error';
  const totalTokenCount = typeof response === 'object' ? response?.usageMetadata?.totalTokenCount : undefined;

  value.count++;

  if (isError) {
    value.errors++;
  }

  // Статистика по токенам считается только по успешным обращениям.
  if (isSuccess && typeof totalTokenCount === 'number' && Number.isFinite(totalTokenCount)) {
    const tokens = value.tokens;
    tokens.total += totalTokenCount;
    tokens.min = tokens.min === null ? totalTokenCount : Math.min(tokens.min, totalTokenCount);
    tokens.max = tokens.max === null ? totalTokenCount : Math.max(tokens.max, totalTokenCount);
  }
};

/** Добавляет статистику набора джобов в накопленный снимок. */
export const addJobsToStatistics = (statistics: Statistics, jobs: Iterable<StatisticsJob>): void => {
  for (const job of jobs) {
    addJobToStatistics(statistics, job);
  }
};

/** Сливает два снимка статистики, изменяя `target`. */
export const mergeStatistics = (target: Statistics, source: Statistics): void => {
  for (const [type, [success, errors]] of Object.entries(source.jobs ?? {})) {
    const counts = target.jobs[type] ?? (target.jobs[type] = [0, 0]);
    counts[0] += success;
    counts[1] += errors;
  }

  for (const [model, sourceValue] of Object.entries(source.models ?? {})) {
    const value = getOrCreateModelStatistics(target, model);
    value.count += sourceValue.count;
    value.errors += sourceValue.errors;
    value.tokens.total += sourceValue.tokens.total;

    if (sourceValue.tokens.min !== null) {
      value.tokens.min = value.tokens.min === null
        ? sourceValue.tokens.min
        : Math.min(value.tokens.min, sourceValue.tokens.min);
    }

    if (sourceValue.tokens.max !== null) {
      value.tokens.max = value.tokens.max === null
        ? sourceValue.tokens.max
        : Math.max(value.tokens.max, sourceValue.tokens.max);
    }
  }
};
