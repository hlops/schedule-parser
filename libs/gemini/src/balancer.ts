import dayjs from 'dayjs';

const models = [
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3.7-flash',
  'gemini-3.8-flash'
] as const;

export type Model = (typeof models)[number];

interface Statistics {
  delayedUntil?: number;
  iteration: number;
}

const getInterval = (iteration: number) => {
  switch (iteration) {
    case 0:
      return 5;
    case 1:
      return 10;
    case 2:
      return 20;
    case 3:
      return 30;
    case 4:
      return 60;
    default:
      return 300;
  }
};

const getRating = (stats: Statistics) => {
  return stats.iteration;
};

class GeminiBalancer {
  private statistics = models.reduce<Record<Model, Statistics>>((acc, name) => {
    acc[name] = {
      iteration: 0,
    };
    return acc;
  }, {} as Record<Model, Statistics>);

  getAvailableModel() {
    const model = [...models]
      .filter(model => !this.statistics[model].delayedUntil || dayjs().isAfter(this.statistics[model].delayedUntil))
      .sort((a, b) => getRating(this.statistics[a]) - getRating(this.statistics[b]))
      .at(0);

    if (model) {
      const statistic = this.statistics[model];
      // set delayed while executing (mark model as busy for 3 minutes).
      statistic.delayedUntil = dayjs().add(3, 'minutes').valueOf();
    }
    return model;
  }

  updateStatistics(model: Model, result: 'success' | 'error', retryDelay?: number) {
    const statistic = this.statistics[model];
    if (result === 'success') {
      statistic.iteration = 0;
      statistic.delayedUntil = undefined;
    } else if (result === 'error') {
      if (retryDelay) {
        // 429 - You exceeded your current quota
        statistic.delayedUntil = dayjs().add(retryDelay, 'seconds').valueOf();
        statistic.iteration = 0;
      } else {
        // 503 - This model is currently experiencing high demand
        statistic.delayedUntil = dayjs().add(getInterval(statistic.iteration), 'seconds').valueOf();
        statistic.iteration++;
      }
    }
  }

  getNearestAvailableTime() {
    return Math.min(
      ...models.map(
        name => this.statistics[name].delayedUntil || 0
      )
    );
  }
}

export const geminiBalancer = new GeminiBalancer();
