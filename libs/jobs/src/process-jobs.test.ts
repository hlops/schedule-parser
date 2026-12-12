import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { Low, Memory } from 'lowdb';
import { Data, getDb, Job } from '@schedule-parser/db';
import { geminiBalancer, parseImage } from '@schedule-parser/gemini';
import { createEvent, getEventsForDate, updateBleCard } from '@schedule-parser/ha';
import { CalendarJobDto, MAX_PARSE_ATTEMPTS, ParsedScheduleDto, ParseJobDto } from '@schedule-parser/shared';
import { processImage, processJobs } from './index';
import { processCheckJob } from './checks';
import { processParseJob } from './parse';

// ---------------------------------------------------------------------------
// Мокаем только внешние границы:
//  - БД (реальный in-memory lowdb, но getDb подменён),
//  - Gemini (сеть/файлы): parseImage + geminiBalancer,
//  - Home Assistant (сеть): getEventsForDate/createEvent,
//  - тяжёлый анализ картинки processCheckJob (sharp + файлы).
// Всё остальное — настоящее: processImage, saveJobs, restartJob,
// processParseJob, цепочка check -> parse -> schedule -> upload.
// ---------------------------------------------------------------------------

vi.mock('@schedule-parser/db', () => ({
  getDb: vi.fn()
}));

vi.mock('@schedule-parser/gemini', () => ({
  parseImage: vi.fn(),
  extractParsedSchedule: vi.fn(),
  geminiBalancer: {
    getAvailableModel: vi.fn(),
    updateStatistics: vi.fn(),
    getNearestAvailableTime: vi.fn()
  }
}));

vi.mock('@schedule-parser/ha', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@schedule-parser/ha')>()),
  getEventsForDate: vi.fn(),
  createEvent: vi.fn(),
  updateBleCard: vi.fn()
}));

vi.mock('./checks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./checks')>()),
  processCheckJob: vi.fn()
}));

// ---------------------------------------------------------------------------

const FILE_NAME = 'schedule-2026-09-29.webp';
const MODEL = 'gemini-3.5-flash';

const parsedSchedule: ParsedScheduleDto = {
  date: '2026-09-29',
  classes: [
    {
      grade: '6А',
      events: [
        {
          summary: 'Математика',
          start_date_time: '2026-09-29T08:30:00',
          end_date_time: '2026-09-29T09:10:00',
          location: '114',
          description: 'Урок: Математика'
        }
      ]
    }
  ]
};

const FINAL_STATES: Job['status'][] = ['done', 'error'];

let db: Low<Data>;

const allJobs = (): Job[] => Object.values(db.data.jobs);
const jobsOfType = (type: Job['type']): Job[] => allJobs().filter((job) => job.type === type);
const findJob = (type: Job['type']): Job | undefined => jobsOfType(type)[0];

const createParseJob = (overrides: Partial<ParseJobDto> = {}): ParseJobDto => ({
  id: 'parse-1',
  fileName: FILE_NAME,
  type: 'parse',
  status: 'processing',
  startAt: Date.now(),
  parseAttempt: 0,
  ...overrides
});

/**
 * processJobs запускает обработчики в фоне и резолвится, не дожидаясь их.
 * Ждём, пока они завершатся (ни одна джоба не останется в processing)
 * и сохранятся созданные ими цепочки, а затем переходим к следующей итерации.
 */
async function runIteration(): Promise<void> {
  await processJobs();

  await vi.waitFor(() => {
    expect(allJobs().some((job) => job.status === 'processing')).toBe(false);
  });

  // Статус меняется до сохранения chained-джобы — даём saveJobs завершиться.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Гоняет processJobs по итерациям, пока все джобы не попадут
 * в финишное состояние ('done' | 'error').
 */
async function runUntilSettled(maxIterations = 100): Promise<{ iterations: number; jobs: Job[] }> {
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    await runIteration();

    const jobs = allJobs();
    if (jobs.length > 0 && jobs.every((job) => FINAL_STATES.includes(job.status))) {
      return { iterations: iteration, jobs };
    }
  }

  throw new Error(
    `Джобы не достигли финишного состояния за ${maxIterations} итераций: ` +
    JSON.stringify(allJobs().map(({ type, status, error }) => ({ type, status, error })))
  );
}

beforeEach(async () => {
  vi.resetAllMocks();

  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);

  // Настоящий lowdb с in-memory адаптером.
  db = new Low<Data>(new Memory<Data>(), { jobs: {}, statistics: { jobs: {}, models: {} } });
  await db.read();
  vi.mocked(getDb).mockResolvedValue(db);

  // Дефолты внешних границ.
  vi.mocked(processCheckJob).mockResolvedValue(true);
  vi.mocked(geminiBalancer.getAvailableModel).mockReturnValue(MODEL);
  vi.mocked(geminiBalancer.updateStatistics).mockReturnValue(undefined);
  vi.mocked(geminiBalancer.getNearestAvailableTime).mockImplementation(() => Date.now());
  vi.mocked(parseImage).mockResolvedValue(parsedSchedule);
  vi.mocked(getEventsForDate).mockResolvedValue([]);
  vi.mocked(createEvent).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// processImage: добавление джобы
// ---------------------------------------------------------------------------

describe('processImage', () => {
  it('добавляет check-джобу в БД (async, статус new) и регистрирует файл', async () => {
    const promise = processImage(FILE_NAME);
    expect(promise).toBeInstanceOf(Promise);
    await promise;

    const jobs = allJobs();
    expect(jobs).toHaveLength(1);

    const job = jobs[0];
    expect(job.type).toBe('check');
    expect(job.status).toBe('new');
    expect(job.fileName).toBe(FILE_NAME);
    expect(job.id).toEqual(expect.any(String));
    expect(job.startAt).toBeLessThanOrEqual(Date.now());
    expect(job.finishedAt).toBeUndefined();
  });

  it('не даёт добавить вторую джобу для того же файла', async () => {
    await processImage(FILE_NAME);
    await expect(processImage(FILE_NAME)).rejects.toThrow(`Job ${FILE_NAME} already exists.`);
    expect(allJobs()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// processJobs: асинхронная работа
// ---------------------------------------------------------------------------

describe('processJobs: асинхронная работа', () => {
  it('запускает async-обработчики, не дожидаясь завершения парсинга картинки', async () => {
    await processImage(FILE_NAME);

    // 1-я итерация: check-джоба -> создаётся parse-джоба.
    await processJobs();
    await vi.waitFor(() => expect(findJob('parse')).toBeDefined());
    expect(findJob('check')?.status).toBe('done');

    const parseJob = findJob('parse');
    expect(parseJob?.status).toBe('new');

    // Откладываем завершение парсинга картинки вручную.
    let resolveParsing!: (value: ParsedScheduleDto) => void;
    const parsing = new Promise<ParsedScheduleDto>((resolve) => {
      resolveParsing = resolve;
    });
    vi.mocked(parseImage).mockReturnValue(parsing);

    // processJobs запускает обработчик и сразу резолвится.
    await processJobs();

    // Ждём, пока обработчик дойдёт до await parseImage.
    await vi.waitFor(() => expect(parseImage).toHaveBeenCalledTimes(1));

    // Пока парсинг не завершён: джоба в processing,
    // зависимая schedule-джоба ещё не создана.
    expect(parseJob?.status).toBe('processing');
    expect(jobsOfType('schedule')).toHaveLength(0);

    // parseImage получает саму джобу и доступную модель.
    expect(parseImage).toHaveBeenCalledWith(parseJob);

    // Завершаем парсинг -> всё продолжается асинхронно.
    resolveParsing(parsedSchedule);
    await vi.waitFor(() => expect(parseJob?.status).toBe('done'));

    expect(parseJob?.finishedAt).toEqual(expect.any(Number));
    await vi.waitFor(() => expect(jobsOfType('schedule')).toHaveLength(1));
  });

  it('запускает готовые джобы параллельно, не дожидаясь друг друга', async () => {
    // Два файла -> две check-джобы -> две parse-джобы.
    await processImage('a.webp');
    await processImage('b.webp');
    await processJobs(); // первая итерация: обе check-джобы -> две parse-джобы
    await vi.waitFor(() => expect(jobsOfType('parse')).toHaveLength(2));

    const started: ParseJobDto[] = [];
    const pendingResolvers: Array<(value: ParsedScheduleDto) => void> = [];
    vi.mocked(parseImage).mockImplementation((job) =>
      new Promise<ParsedScheduleDto>((resolve) => {
        started.push(job);
        pendingResolvers.push(resolve);
      })
    );

    await processJobs();

    // Обе parse-джобы запустились, не дожидаясь завершения друг друга.
    await vi.waitFor(() => expect(started).toHaveLength(2));

    pendingResolvers[0](parsedSchedule);
    pendingResolvers[1](parsedSchedule);

    await vi.waitFor(() =>
      expect(jobsOfType('parse').every((job) => job.status === 'done')).toBe(true)
    );
    // schedule-джобы для обоих файлов созданы (по одной на каждую parse-джобу).
    await vi.waitFor(() => expect(jobsOfType('schedule')).toHaveLength(2));
  });

  it('джоба со startAt в будущем не обрабатывается до наступления времени', async () => {
    await processImage(FILE_NAME);
    const job = findJob('check');
    assert(job);
    job.startAt = Date.now() + 60_000;

    await processJobs();

    expect(processCheckJob).not.toHaveBeenCalled();
    expect(job.status).toBe('new');
  });

  it('новые джобы, созданные в этой итерации, обрабатываются только на следующей', async () => {
    await processImage(FILE_NAME);

    await processJobs(); // check -> создаёт parse, но в этой же итерации его не берёт
    await vi.waitFor(() => expect(findJob('parse')).toBeDefined());

    expect(parseImage).not.toHaveBeenCalled();
    expect(findJob('parse')?.status).toBe('new');
  });
});

// ---------------------------------------------------------------------------
// Несколько итераций до финишного состояния: полная цепочка
// ---------------------------------------------------------------------------

describe('processJobs: итерации до финишного состояния', () => {
  it('доводит джобу, добавленную через processImage, до финала за несколько итераций', async () => {
    await processImage(FILE_NAME);
    expect(jobsOfType('check')).toHaveLength(1);

    const { iterations, jobs } = await runUntilSettled();

    // check -> parse -> schedule -> upload = 4 стадии, 4 итерации.
    expect(iterations).toBe(4);
    expect(iterations).toBeGreaterThan(1); // точно несколько итераций

    // Все джобы в финишном состоянии.
    expect(jobs.every((job) => FINAL_STATES.includes(job.status))).toBe(true);

    // Полная цепочка создана и завершена.
    expect(jobsOfType('check')).toHaveLength(1);
    expect(jobsOfType('parse')).toHaveLength(1);
    expect(jobsOfType('schedule')).toHaveLength(1);
    expect(jobsOfType('upload')).toHaveLength(1);
    expect(jobs.every((job) => job.status === 'done')).toBe(true);

    // Все джобы цепочки принадлежат одному файлу.
    expect(jobs.every((job) => job.fileName === FILE_NAME)).toBe(true);

    // Каждая стадия ждёт предыдущую: finishedAt не раньше startAt.
    for (const job of jobs) {
      expect(job.finishedAt).toEqual(expect.any(Number));
      expect(job.finishedAt).toBeGreaterThanOrEqual(job.startAt);
    }

    // Стадии выполнялись по порядку (по времени финиша).
    const byFinish = [...jobs].sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
    expect(byFinish.map((job) => job.type)).toEqual(['check', 'parse', 'schedule', 'upload']);

    // Однократные вызовы внешних границ.
    expect(processCheckJob).toHaveBeenCalledTimes(1);
    expect(parseImage).toHaveBeenCalledTimes(1);
    expect(createEvent).toHaveBeenCalledTimes(1);
    expect(createEvent).toHaveBeenCalledWith(
      'calendar.dima',
      expect.objectContaining({ summary: 'Математика' })
    );
    expect(updateBleCard).toHaveBeenCalledWith('calendar.dima');

    // События календаря собраны из результата парсинга.
    const uploadJob = findJob('upload') as CalendarJobDto;
    expect(uploadJob.calendarId).toBe('HA-Dima'); // календарь по классу из calendarInstances
    expect(uploadJob.events).toEqual(parsedSchedule.classes[0].events);
  });

  it('повторный прогон после завершения не переобрабатывает финишные джобы', async () => {
    await processImage(FILE_NAME);
    await runUntilSettled();

    const callsAfterSettle = vi.mocked(parseImage).mock.calls.length;
    const jobsAfterSettle = allJobs().length;

    await processJobs();
    await processJobs();

    expect(parseImage).toHaveBeenCalledTimes(callsAfterSettle);
    expect(allJobs()).toHaveLength(jobsAfterSettle);
    expect(allJobs().every((job) => FINAL_STATES.includes(job.status))).toBe(true);
  });

  it('несколько файлов, добавленных через processImage, доводятся до финала независимо', async () => {
    await processImage('a.webp');
    await processImage('b.webp');

    const { jobs } = await runUntilSettled();

    expect(jobs.every((job) => FINAL_STATES.includes(job.status))).toBe(true);
    // По одной цепочке на файл.
    expect(jobsOfType('parse').map((job) => job.fileName).sort()).toEqual(['a.webp', 'b.webp']);
    expect(jobsOfType('schedule')).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Фокус: processParseJob — ожидание парсинга + пересоздание джобы при ошибке
// ---------------------------------------------------------------------------

describe('processParseJob (через processJobs)', () => {
  it('ждёт завершения parseImage и создаёт schedule-джобу из результата', async () => {
    await processImage(FILE_NAME);
    await processJobs(); // check -> parse

    const { jobs } = await runUntilSettled();

    const parseJob = jobsOfType('parse')[0];
    expect(parseJob.status).toBe('done');
    expect((parseJob as ParseJobDto).model).toBe(MODEL);

    const scheduleJob = jobsOfType('schedule')[0];
    expect(scheduleJob).toMatchObject({
      fileName: FILE_NAME,
      type: 'schedule',
      status: 'done'
    });

    // Балансер уведомлён об успехе.
    expect(geminiBalancer.updateStatistics).toHaveBeenCalledWith(MODEL, 'success');
    expect(jobs.some((job) => job.status === 'error')).toBe(false);
  });

  it('при недоступной модели не вызывает parseImage, джоба -> pending и ждёт следующей итерации', async () => {
    await processImage(FILE_NAME);
    await processJobs(); // check -> parse
    await vi.waitFor(() => expect(findJob('parse')).toBeDefined());

    const parseJob = findJob('parse') as ParseJobDto;
    const nearestAvailableTime = Date.now() + 60_000;

    vi.mocked(geminiBalancer.getAvailableModel).mockReturnValue(undefined);
    vi.mocked(geminiBalancer.getNearestAvailableTime).mockReturnValue(nearestAvailableTime);

    await processJobs(); // попытка parse без доступной модели
    await vi.waitFor(() => expect(parseJob.status).toBe('pending'));

    expect(parseImage).not.toHaveBeenCalled();
    expect(parseJob.status).toBe('pending'); // не done и не error
    expect(parseJob.startAt).toBe(nearestAvailableTime); // отложено до доступности модели
    expect(jobsOfType('schedule')).toHaveLength(0); // цепочка не продолжена
    expect(parseJob.parseAttempt).toBe(0); // попытка парсинга не считается
    expect(allJobs().filter((job) => job.type === 'parse')).toHaveLength(1); // джоба не пересоздана

    // Пока startAt в будущем — джоба не подхватывается.
    await processJobs();
    expect(parseJob.status).toBe('pending');
    expect(parseImage).not.toHaveBeenCalled();

    // Модель появилась и время наступило — джоба обрабатывается, цепочка продолжается.
    vi.mocked(geminiBalancer.getAvailableModel).mockReturnValue(MODEL);
    parseJob.startAt = Date.now();

    const { jobs } = await runUntilSettled();
    expect(parseImage).toHaveBeenCalledTimes(1);
    expect(jobs.every((job) => FINAL_STATES.includes(job.status))).toBe(true);
    expect(jobsOfType('schedule')).toHaveLength(1);
  });

  it('при ошибке парсинга джоба помечается error, а затем пересоздаётся новой (не in-place)', async () => {
    vi.mocked(parseImage).mockRejectedValue(new Error('Gemini вернул HTTP 503'));

    await processImage(FILE_NAME);
    await processJobs(); // check -> parse
    await vi.waitFor(() => expect(findJob('parse')).toBeDefined());

    const originalParse = findJob('parse') as ParseJobDto;

    await processJobs(); // parse attempt 0 падает -> error + restart
    await vi.waitFor(() => expect(originalParse.status).toBe('error'));
    await vi.waitFor(() => expect(jobsOfType('parse')).toHaveLength(2));

    // Исходная джоба остаётся в БД в error, не переиспользуется.
    expect(originalParse.status).toBe('error');
    expect(originalParse.error).toContain('Gemini вернул HTTP 503');
    expect(originalParse.finishedAt).toEqual(expect.any(Number));
    expect(originalParse.parseAttempt).toBe(0);

    // Создана НОВАЯ parse-джоба: новый id, status 'new', parseAttempt+1, startAt=now.
    const parseJobs = jobsOfType('parse') as ParseJobDto[];
    expect(parseJobs).toHaveLength(2);

    const restarted = parseJobs.find((job) => job.id !== originalParse.id);
    expect(restarted?.status).toBe('new');
    expect(restarted?.parseAttempt).toBe(originalParse.parseAttempt + 1);
    expect(restarted?.fileName).toBe(FILE_NAME);
    expect(restarted?.startAt).toBeLessThanOrEqual(Date.now());
    expect(restarted?.finishedAt).toBeUndefined();
    expect(restarted?.error).toBeUndefined();

    // Балансер уведомлён об ошибке модели.
    expect(geminiBalancer.updateStatistics).toHaveBeenCalledWith(MODEL, 'error', undefined);

    // Цепочка пока не продолжена.
    expect(jobsOfType('schedule')).toHaveLength(0);
  });

  it('пересозданная джоба обрабатывается на следующих итерациях; временная ошибка не ломает цепочку', async () => {
    // Первый парсинг падает, второй (пересозданная джоба) — успешен.
    vi.mocked(parseImage)
      .mockRejectedValueOnce(new Error('temporary Gemini error'))
      .mockResolvedValue(parsedSchedule);

    await processImage(FILE_NAME);

    const { jobs, iterations } = await runUntilSettled();

    expect(parseImage).toHaveBeenCalledTimes(2);
    expect(iterations).toBeGreaterThanOrEqual(4); // +1 итерация на пересозданную джобу

    const parseJobs = jobsOfType('parse') as ParseJobDto[];
    expect(parseJobs).toHaveLength(2);

    const failed = parseJobs.find((job) => job.status === 'error');
    const restarted = parseJobs.find((job) => job.status === 'done');

    expect(failed?.parseAttempt).toBe(0);
    expect(failed?.error).toContain('temporary Gemini error');

    expect(restarted?.parseAttempt).toBe(1);
    expect(restarted?.id).not.toBe(failed?.id);
    expect(restarted?.fileName).toBe(failed?.fileName);
    expect(restarted?.error).toBeUndefined();

    // После успешного повтора цепочка доходит до финала.
    expect(jobsOfType('schedule')).toHaveLength(1);
    expect(jobsOfType('schedule')[0].status).toBe('done');
    expect(jobsOfType('upload')).toHaveLength(1);
    expect(jobsOfType('upload')[0].status).toBe('done');
    expect(jobs.every((job) => FINAL_STATES.includes(job.status))).toBe(true);
  });

  it(`при постоянной ошибке парсинга пересоздаёт джобу, пока parseAttempt < MAX_PARSE_ATTEMPTS (${MAX_PARSE_ATTEMPTS}), затем останавливается`, async () => {
    vi.mocked(parseImage).mockRejectedValue(new Error('Gemini недоступен'));

    await processImage(FILE_NAME);

    const { jobs } = await runUntilSettled();

    const parseJobs = jobsOfType('parse') as ParseJobDto[];

    // Начальная джоба (attempt 0) + по одной пересозданной на каждую неудачную
    // попытку с parseAttempt < MAX_PARSE_ATTEMPTS.
    expect(parseJobs).toHaveLength(MAX_PARSE_ATTEMPTS + 1);

    const attempts = parseJobs.map((job) => job.parseAttempt).sort((a, b) => a - b);
    expect(attempts).toEqual(Array.from({ length: MAX_PARSE_ATTEMPTS + 1 }, (_, i) => i));

    // Каждая попытка реально выполнялась и завершилась ошибкой.
    expect(parseImage).toHaveBeenCalledTimes(MAX_PARSE_ATTEMPTS + 1);
    expect(parseJobs.every((job) => job.status === 'error')).toBe(true);
    expect(parseJobs.every((job) => typeof job.error === 'string' && job.error.length > 0)).toBe(true);
    expect(parseJobs.every((job) => job.finishedAt != null)).toBe(true);

    // Уникальные id — это действительно НОВЫЕ джобы, а не перезаписанные.
    expect(new Set(parseJobs.map((job) => job.id)).size).toBe(parseJobs.length);

    // Последняя попытка (parseAttempt === MAX_PARSE_ATTEMPTS) НЕ пересоздаётся.
    const last = parseJobs.find((job) => job.parseAttempt === MAX_PARSE_ATTEMPTS);
    assert(last);

    expect(last.status).toBe('error');

    // Больше попыток парсинга нет; цепочка дальше не идёт.
    expect(jobsOfType('schedule')).toHaveLength(0);
    expect(jobsOfType('upload')).toHaveLength(0);

    // check-джоба успешна, ошибки только у parse-попыток.
    expect(jobsOfType('check')[0].status).toBe('done');

    // Финишное состояние для всех.
    expect(jobs.every((job) => FINAL_STATES.includes(job.status))).toBe(true);
  });

  it('ошибка check-джобы не пересоздаёт джобу (restart только для parse)', async () => {
    vi.mocked(processCheckJob).mockRejectedValue(new Error('image broken'));

    await processImage(FILE_NAME);

    await runUntilSettled();

    expect(jobsOfType('check')).toHaveLength(1);
    expect(jobsOfType('check')[0].status).toBe('error');
    expect(jobsOfType('check')[0].error).toContain('image broken');
    expect(jobsOfType('parse')).toHaveLength(0); // цепочка не продолжена
    expect(allJobs()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// processParseJob как юнит (прямой вызов)
// ---------------------------------------------------------------------------

describe('processParseJob (юнит)', () => {
  it('не резолвится, пока parseImage не завершится; возвращает результат парсинга', async () => {
    let resolveParsing!: (value: ParsedScheduleDto) => void;
    vi.mocked(parseImage).mockReturnValue(
      new Promise<ParsedScheduleDto>((resolve) => {
        resolveParsing = resolve;
      })
    );

    const job = createParseJob();
    let settled = false;
    const promise = processParseJob(job).then((result) => {
      settled = true;
      return result;
    });

    await vi.waitFor(() => expect(parseImage).toHaveBeenCalledTimes(1));
    expect(settled).toBe(false);

    resolveParsing(parsedSchedule);

    await expect(promise).resolves.toEqual(parsedSchedule);
    expect(settled).toBe(true);
    expect(job.model).toBe(MODEL);
    expect(geminiBalancer.updateStatistics).toHaveBeenCalledWith(MODEL, 'success');
  });

  it('при ошибке parseImage уведомляет балансер и пробрасывает исключение дальше', async () => {
    const error = new Error('Gemini вернул невалидный json для расписания');
    vi.mocked(parseImage).mockRejectedValue(error);

    const job = createParseJob();

    await expect(processParseJob(job)).rejects.toThrow('Gemini вернул невалидный json для расписания');
    expect(geminiBalancer.updateStatistics).toHaveBeenCalledWith(MODEL, 'error', undefined);
    // сам processParseJob джобу НЕ пересоздаёт и статус не меняет — это делает processJobs
    expect(job.status).toBe('processing');
  });

  it('прокидывает retryDelay из RetryDelayError (RetryInfo) в балансер', async () => {
    const retryError = Object.assign(new Error('Gemini вернул HTTP 429'), {
      details: [
        { '@type': 'some.other.Detail', retryDelay: '999s' },
        { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '42s' }
      ]
    });
    vi.mocked(parseImage).mockRejectedValue(retryError);

    await expect(processParseJob(createParseJob())).rejects.toThrow('Gemini вернул HTTP 429');
    expect(geminiBalancer.updateStatistics).toHaveBeenCalledWith(MODEL, 'error', 42);
  });

  it('возвращает false и откладывает startAt, если нет доступной модели; parseImage не вызывается', async () => {
    vi.mocked(geminiBalancer.getAvailableModel).mockReturnValue(undefined);
    const nearestAvailableTime = Date.now() + 30_000;
    vi.mocked(geminiBalancer.getNearestAvailableTime).mockReturnValue(nearestAvailableTime);

    const job = createParseJob({ startAt: 0 });

    await expect(processParseJob(job)).resolves.toBe(false);

    expect(job.startAt).toBe(nearestAvailableTime);
    expect(parseImage).not.toHaveBeenCalled();
    expect(geminiBalancer.updateStatistics).not.toHaveBeenCalled();
  });
});
