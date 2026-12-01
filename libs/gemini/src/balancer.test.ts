import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Model } from './balancer';

// geminiBalancer — синглтон; для каждого теста поднимаем свежий экземпляр.
// Время мокается (dayjs использует Date.now).

let geminiBalancer: typeof import('./balancer').geminiBalancer;

const NOW = new Date('2026-09-29T08:00:00Z').getTime();

const ALL_MODELS: Model[] = ['gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3.7-flash', 'gemini-3.8-flash'];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.resetModules();
  ({ geminiBalancer } = await import('./balancer'));
});

afterEach(() => {
  vi.useRealTimers();
});

/** Все модели, кроме `keep`, заняты на час. */
function isolateModel(keep: Model): void {
  for (const model of ALL_MODELS.filter((m) => m !== keep)) {
    geminiBalancer.updateStatistics(model, 'error', 3600);
  }
}

// ---------------------------------------------------------------------------

describe('geminiBalancer', () => {
  describe('getAvailableModel', () => {
    it('свежий балансер отдаёт первую модель', () => {
      expect(geminiBalancer.getAvailableModel()).toBe('gemini-3.5-flash');
    });

    it('возвращает модель из известного списка', () => {
      const model = geminiBalancer.getAvailableModel();
      expect(ALL_MODELS).toContain(model);
    });

    it('помечает выбранную модель занятой: сразу следующий вызов даёт ДРУГУЮ модель', () => {
      const first = geminiBalancer.getAvailableModel();
      const second = geminiBalancer.getAvailableModel();

      expect(first).toBeDefined();
      expect(second).toBeDefined();
      expect(second).not.toBe(first);
    });

    it('пока все 4 модели заняты, возвращает undefined; через 3 минуты модель снова доступна', () => {
      const taken = new Set<string>();
      for (let i = 0; i < ALL_MODELS.length; i++) {
        const model = geminiBalancer.getAvailableModel();
        assert(model);
        taken.add(model);
      }
      expect(taken.size).toBe(ALL_MODELS.length);

      // все заняты на 3 минуты
      expect(geminiBalancer.getAvailableModel()).toBeUndefined();

      vi.advanceTimersByTime(3 * 60 * 1000 - 1);
      expect(geminiBalancer.getAvailableModel()).toBeUndefined();

      vi.advanceTimersByTime(2); // итого +3 минуты +1мс
      expect(geminiBalancer.getAvailableModel()).toBeDefined();
    });

    it('не выдаёт модель, задержанную до будущего момента; после срока — выдаёт', () => {
      isolateModel('gemini-3.5-flash');
      // все кроме gemini-3.5-flash заняты на час; она свободна
      expect(geminiBalancer.getAvailableModel()).toBe('gemini-3.5-flash');

      // остальные освободятся через час; gemini-3.5-flash занята на 3 минуты сейчас
      vi.advanceTimersByTime(3 * 60 * 1000 + 1);
      // gemini-3.5-flash свободна снова, остальные ещё заняты на ~57 минут
      expect(geminiBalancer.getAvailableModel()).toBe('gemini-3.5-flash');
    });

    it('при прочих равных предпочитает модель с меньшим iteration', () => {
      const model = 'gemini-3.8-flash'; // не первая в списке
      geminiBalancer.updateStatistics(model, 'error'); // iteration=1, +5s backoff
      vi.advanceTimersByTime(5001); // модель снова доступна

      // доступна вся четвёрка; у model iteration=1, у остальных 0 -> она НЕ выбирается первой
      expect(geminiBalancer.getAvailableModel()).not.toBe(model);
      expect(geminiBalancer.getAvailableModel()).toBeDefined();
    });
  });

  describe('updateStatistics: success', () => {
    it('сбрасывает занятость (delayedUntil) — модель снова доступна сразу', () => {
      const model = geminiBalancer.getAvailableModel();
      assert(model);

      // модель занята балансером на 3 минуты
      geminiBalancer.updateStatistics(model, 'success');

      isolateModel(model); // все остальные — заняты
      expect(geminiBalancer.getAvailableModel()).toBe(model);
    });

    it('сбрасывает накопленную ошибочность (iteration): после success следующая ошибка даёт минимальный backoff', () => {
      const model = 'gemini-3.5-flash';
      isolateModel(model);

      // накапливаем ошибки -> растущий backoff
      geminiBalancer.updateStatistics(model, 'error'); // +5s, iteration=1
      geminiBalancer.updateStatistics(model, 'error'); // +10s, iteration=2

      // success сбрасывает всё
      geminiBalancer.updateStatistics(model, 'success');

      const now = Date.now();
      geminiBalancer.updateStatistics(model, 'error'); // снова +5s (getInterval(0)), iteration=1
      expect(geminiBalancer.getNearestAvailableTime()).toBe(now + 5000);
    });
  });

  describe('updateStatistics: error — backoff', () => {
    it('задерживает модель; после срока модель снова доступна', () => {
      const model = 'gemini-3.5-flash';
      isolateModel(model);

      geminiBalancer.updateStatistics(model, 'error'); // +5s
      expect(geminiBalancer.getAvailableModel()).toBeUndefined();

      vi.advanceTimersByTime(4999);
      expect(geminiBalancer.getAvailableModel()).toBeUndefined();

      vi.advanceTimersByTime(2); // граница строгая: isAfter(delayedUntil)
      expect(geminiBalancer.getAvailableModel()).toBe(model);
    });

    it('интервалы растут: 5s -> 10s -> 20s -> 30s -> 60s -> 300s', () => {
      const model = 'gemini-3.5-flash';
      isolateModel(model);

      const expected = [5000, 10000, 20000, 30000, 60000, 300000];
      for (const intervalMs of expected) {
        const now = Date.now();
        geminiBalancer.updateStatistics(model, 'error');
        expect(geminiBalancer.getNearestAvailableTime()).toBe(now + intervalMs);
      }
    });

    it('с retryDelay (секунды, как в Google RetryInfo) — задержка ровно retryDelay, iteration сбрасывается', () => {
      const model = 'gemini-3.5-flash';
      isolateModel(model);

      const now = Date.now();
      geminiBalancer.updateStatistics(model, 'error', 42); // 429 RetryInfo
      expect(geminiBalancer.getNearestAvailableTime()).toBe(now + 42000);
      expect(geminiBalancer.getAvailableModel()).toBeUndefined();

      vi.advanceTimersByTime(41999);
      expect(geminiBalancer.getAvailableModel()).toBeUndefined();
      vi.advanceTimersByTime(2); // граница строгая: isAfter(delayedUntil)
      expect(geminiBalancer.getAvailableModel()).toBe(model);
    });

    it('retryDelay имеет приоритет над backoff и сбрасывает накопленный iteration', () => {
      const model = 'gemini-3.5-flash';
      isolateModel(model);

      geminiBalancer.updateStatistics(model, 'error'); // iteration=1, +5s
      geminiBalancer.updateStatistics(model, 'error'); // iteration=2, +10s

      const now = Date.now();
      geminiBalancer.updateStatistics(model, 'error', 7); // iteration=0, +7s
      expect(geminiBalancer.getNearestAvailableTime()).toBe(now + 7000);

      // следующая ошибка без retryDelay — снова минимальный backoff 5s
      const now2 = Date.now();
      geminiBalancer.updateStatistics(model, 'error'); // iteration=0->1, +5s
      expect(geminiBalancer.getNearestAvailableTime()).toBe(now2 + 5000);
    });
  });

  describe('getNearestAvailableTime', () => {
    it('никто не задержан -> 0', () => {
      expect(geminiBalancer.getNearestAvailableTime()).toBe(0);
    });

    it('если хоть одна модель свободна -> 0', () => {
      geminiBalancer.updateStatistics('gemini-3.5-flash', 'error', 3600);
      expect(geminiBalancer.getNearestAvailableTime()).toBe(0); // остальные не задержаны
    });

    it('все заняты -> минимальный delayedUntil', () => {
      const model = geminiBalancer.getAvailableModel(); // +3 минуты
      for (let i = 0; i < ALL_MODELS.length - 1; i++) geminiBalancer.getAvailableModel();

      const t = geminiBalancer.getNearestAvailableTime();
      expect(t).toBeGreaterThan(Date.now());
      expect(t).toBeLessThanOrEqual(Date.now() + 3 * 60 * 1000);
      expect(geminiBalancer.getAvailableModel()).toBeUndefined();
      expect(model).toBeDefined();
    });
  });
});
