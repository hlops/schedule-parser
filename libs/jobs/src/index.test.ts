import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Data, getDb, Job } from '@schedule-parser/db';
import { processJobs } from './index';
import { processCheckJob } from './checks';
import { Low } from 'lowdb';

vi.mock('@schedule-parser/db', () => ({
  getDb: vi.fn(),
}));
vi.mock('./checks', () => ({
  processCheckJob: vi.fn(),
}));

const mockDb = {
  data: { jobs: {} as Record<string, Job> },
  write: vi.fn(),
} as unknown as Low<Data>;

const createMockJob = (overrides: Partial<Job> = {}): Job => ({
  id: 'job-1',
  fileName: 'test.jpg',
  type: 'check',
  status: 'new',
  startAt: Date.now(),
  ...overrides,
});

/**
 * processJobs запускает обработчики в фоне и резолвится, не дожидаясь их.
 * Поэтому результат проверяем через ожидание нужного состояния.
 */
const waitForStatus = (job: Job, status: Job['status']) =>
  vi.waitFor(() => expect(job.status).toBe(status));

beforeEach(async () => {
  vi.resetAllMocks();
  mockDb.data.jobs = {};
  (getDb as ReturnType<typeof vi.fn>).mockResolvedValue(mockDb);
  vi.mocked(processCheckJob).mockResolvedValue(true);

  // «Сжигаем» первую итерацию на пустой БД: приложение на первом вызове
  // дополнительно подхватывает зависшие processing-джобы, а тесты ниже
  // проверяют обычный режим обработки.
  await processJobs();
});

describe('processJobs race condition fix', () => {
  it('пропускает джобы со статусом done, не перезаписывая их в processing', async () => {
    const doneJob = createMockJob({ status: 'done' });
    mockDb.data.jobs[doneJob.id] = doneJob;

    await processJobs();

    expect(doneJob.status).toBe('done');
    expect(doneJob.finishedAt).toBeUndefined();
    expect(processCheckJob).not.toHaveBeenCalled();
    expect(mockDb.write).not.toHaveBeenCalled();
  });

  it('пропускает джобы со статусом error', async () => {
    const errorJob = createMockJob({ status: 'error', error: 'some error' });
    mockDb.data.jobs[errorJob.id] = errorJob;

    await processJobs();

    expect(errorJob.status).toBe('error');
    expect(processCheckJob).not.toHaveBeenCalled();
  });

  it('пропускает джобы со статусом processing (защита от гонки)', async () => {
    const processingJob = createMockJob({ status: 'processing' });
    mockDb.data.jobs[processingJob.id] = processingJob;

    await processJobs();

    expect(processingJob.status).toBe('processing');
    expect(processCheckJob).not.toHaveBeenCalled();
  });

  it('обрабатывает джобы со статусом new и устанавливает статус done', async () => {
    const newJob = createMockJob({ status: 'new' });
    mockDb.data.jobs[newJob.id] = newJob;

    await processJobs();
    await waitForStatus(newJob, 'done');

    expect(newJob.finishedAt).toBeDefined();
    expect(processCheckJob).toHaveBeenCalledWith(newJob);
    await vi.waitFor(() => expect(mockDb.write).toHaveBeenCalled());
  });

  it('не перезаписывает статус done если джоб уже завершён', async () => {
    const job = createMockJob({ status: 'new' });
    mockDb.data.jobs[job.id] = job;

    // Первый вызов завершает джоб
    await processJobs();
    await waitForStatus(job, 'done');

    // Повторный вызов — джоб должен остаться done, не быть перезаписанным в processing
    await processJobs();
    await waitForStatus(job, 'done');

    expect(processCheckJob).toHaveBeenCalledTimes(1);
  });

  it('обрабатывает только новые джобы, не трогая уже завершённые', async () => {
    const newJob = createMockJob({ id: "new", status: 'new' });
    const doneJob = createMockJob({ id: "done", status: 'done' });
    const errorJob = createMockJob({ id: "error", status: 'error' });

    mockDb.data.jobs[newJob.id] = newJob;
    mockDb.data.jobs[doneJob.id] = doneJob;
    mockDb.data.jobs[errorJob.id] = errorJob;

    await processJobs();
    await waitForStatus(newJob, 'done');

    expect(doneJob.status).toBe('done');
    expect(errorJob.status).toBe('error');
    expect(processCheckJob).toHaveBeenCalledTimes(1);
    expect(processCheckJob).toHaveBeenCalledWith(newJob);
    await vi.waitFor(() => expect(mockDb.write).toHaveBeenCalled());
  });
});
