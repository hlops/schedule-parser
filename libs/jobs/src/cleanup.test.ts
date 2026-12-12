import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { access, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Data, Job, ParseJob } from '@schedule-parser/db';
import type { Low } from 'lowdb';
import { getDb } from '@schedule-parser/db';
import { cleanupOldData } from './cleanup';

vi.mock('@schedule-parser/db', () => ({
  getDb: vi.fn()
}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-10T00:00:00Z');
const RETENTION = 30 * DAY;
const OLD = NOW - 40 * DAY;
const RECENT = NOW - 10 * DAY;

const mockDb = {
  data: {
    jobs: {} as Record<string, Job>,
    statistics: { jobs: {}, models: {} }
  },
  write: vi.fn()
} as unknown as Low<Data>;

let uploadsDir: string;

const createJob = (overrides: Partial<Job> & Pick<Job, 'id' | 'fileName'>): Job => ({
  type: 'check',
  status: 'done',
  startAt: OLD,
  ...overrides
});

const createImage = async (name: string, mtime: number) => {
  const filePath = join(uploadsDir, name);
  await writeFile(filePath, 'image');
  await utimes(filePath, new Date(mtime), new Date(mtime));
  return filePath;
};

const exists = (filePath: string) =>
  access(filePath).then(() => true, () => false);

beforeEach(async () => {
  vi.resetAllMocks();
  uploadsDir = await mkdtemp(join(tmpdir(), 'schedule-cleanup-'));
  mockDb.data.jobs = {};
  mockDb.data.statistics = { jobs: {}, models: {} };
  vi.mocked(getDb).mockResolvedValue(mockDb);
});

afterEach(async () => {
  await rm(uploadsDir, { recursive: true, force: true });
});

describe('cleanupOldData', () => {
  it('удаляет старые группы джобов и неиспользуемые старые изображения', async () => {
    mockDb.data.jobs = {
      'old-1': createJob({ id: 'old-1', fileName: 'old.jpg' }),
      'old-2': createJob({ id: 'old-2', fileName: 'old.jpg', type: 'parse' }),
      recent: createJob({ id: 'recent', fileName: 'recent.jpg', startAt: RECENT }),
      active: createJob({ id: 'active', fileName: 'active.jpg', status: 'processing' }),
      'mixed-old': createJob({ id: 'mixed-old', fileName: 'mixed.jpg' }),
      'mixed-new': createJob({ id: 'mixed-new', fileName: 'mixed.jpg', startAt: RECENT })
    };

    const oldImage = await createImage('old.jpg', OLD);
    const recentImage = await createImage('recent.jpg', OLD);
    const activeImage = await createImage('active.jpg', OLD);
    const mixedImage = await createImage('mixed.jpg', OLD);
    const orphanOldImage = await createImage('orphan-old.jpg', OLD);
    const orphanNewImage = await createImage('orphan-new.jpg', RECENT);

    const result = await cleanupOldData({ now: NOW, retentionMs: RETENTION, uploadsDir });

    expect(result).toEqual({ deletedJobs: 2, deletedImages: 2 });
    expect(Object.keys(mockDb.data.jobs).sort()).toEqual(['active', 'mixed-new', 'mixed-old', 'recent']);
    expect(mockDb.write).toHaveBeenCalledTimes(1);
    expect(mockDb.data.statistics).toEqual({
      jobs: { check: [1, 0], parse: [1, 0] },
      models: {}
    });

    await expect(exists(oldImage)).resolves.toBe(false);
    await expect(exists(orphanOldImage)).resolves.toBe(false);

    // Картинка со старой mtime сохраняется, пока на неё ссылается свежая джоба.
    await expect(exists(recentImage)).resolves.toBe(true);
    await expect(exists(activeImage)).resolves.toBe(true);
    await expect(exists(mixedImage)).resolves.toBe(true);
    await expect(exists(orphanNewImage)).resolves.toBe(true);
  });

  it('сохраняет статистику моделей удалённых parse-джобов', async () => {
    const successfulParse: ParseJob = {
      ...createJob({ id: 'old-parse', fileName: 'old.jpg', type: 'parse' }),
      model: 'gemini-3.5-flash',
      response: { usageMetadata: { totalTokenCount: 120 } }
    };
    const anotherSuccessfulParse: ParseJob = {
      ...createJob({ id: 'old-parse-2', fileName: 'old.jpg', type: 'parse' }),
      model: 'gemini-3.5-flash',
      response: { usageMetadata: { totalTokenCount: 80 } }
    };
    const failedParse: ParseJob = {
      ...createJob({ id: 'failed-parse', fileName: 'old.jpg', type: 'parse', status: 'error', error: 'boom' }),
      model: 'gemini-3.5-flash'
    };

    mockDb.data.jobs = {
      [successfulParse.id]: successfulParse,
      [anotherSuccessfulParse.id]: anotherSuccessfulParse,
      [failedParse.id]: failedParse
    };

    await cleanupOldData({ now: NOW, retentionMs: RETENTION, uploadsDir });

    expect(mockDb.data.statistics).toEqual({
      jobs: { parse: [2, 1] },
      models: {
        'gemini-3.5-flash': {
          count: 3,
          errors: 1,
          tokens: { min: 80, max: 120, total: 200 }
        }
      }
    });
  });

  it('не падает, если каталога загрузок ещё нет', async () => {
    mockDb.data.jobs = {
      old: createJob({ id: 'old', fileName: 'old.jpg' })
    };

    const result = await cleanupOldData({
      now: NOW,
      retentionMs: RETENTION,
      uploadsDir: join(uploadsDir, 'missing')
    });

    expect(result).toEqual({ deletedJobs: 1, deletedImages: 0 });
  });
});
