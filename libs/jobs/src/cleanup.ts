import { readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Dirent } from 'node:fs';
import { getDb, Job } from '@schedule-parser/db';
import { UPLOADS_DIR } from '@schedule-parser/shared';
import { deleteJobs } from './job';

/** Срок хранения джобов и изображений — 30 дней. */
export const DATA_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const ACTIVE_STATUSES = new Set<Job['status']>(['new', 'processing', 'pending']);

export interface CleanupOptions {
  /** Текущее время, мс. Удобно подменять в тестах. */
  now?: number;
  /** Срок хранения, мс. */
  retentionMs?: number;
  /** Каталог загруженных изображений. */
  uploadsDir?: string;
}

export interface CleanupResult {
  deletedJobs: number;
  deletedImages: number;
}

/**
 * Удаляет устаревшие данные.
 *
 * Джобы удаляются группой по `fileName`: если хотя бы одна джоба файла ещё
 * активна (`new`/`processing`/`pending`) или новее срока хранения, история
 * файла сохраняется целиком. Это не оставляет «висячих» parent-ссылок и не
 * удаляет картинку, которая ещё нужна свежей джобе.
 *
 * Изображения удаляются, только если на них больше не ссылается ни одна
 * оставшаяся джоба и их mtime старше срока хранения.
 */
export async function cleanupOldData(options: CleanupOptions = {}): Promise<CleanupResult> {
  const now = options.now ?? Date.now();
  const retentionMs = options.retentionMs ?? DATA_RETENTION_MS;
  const uploadsDir = options.uploadsDir ?? UPLOADS_DIR;
  const cutoff = now - retentionMs;

  const db = await getDb();
  const latestByFile = new Map<string, { startAt: number; hasActive: boolean }>();

  for (const job of Object.values(db.data.jobs)) {
    const current = latestByFile.get(job.fileName);
    const hasActive = ACTIVE_STATUSES.has(job.status);

    if (!current) {
      latestByFile.set(job.fileName, { startAt: job.startAt, hasActive });
      continue;
    }

    current.startAt = Math.max(current.startAt, job.startAt);
    if (hasActive) {
      current.hasActive = true;
    }
  }

  const expiredFiles = new Set<string>();
  for (const [fileName, info] of latestByFile) {
    if (!info.hasActive && info.startAt < cutoff) {
      expiredFiles.add(fileName);
    }
  }

  const deletedJobIds = await deleteJobs(
    (job) =>
      expiredFiles.has(job.fileName) &&
      !ACTIVE_STATUSES.has(job.status) &&
      job.startAt < cutoff,
    db
  );
  const referencedFiles = new Set(Object.values(db.data.jobs).map((job) => job.fileName));

  let deletedImages = 0;
  let entries: Dirent[];

  try {
    entries = await readdir(uploadsDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { deletedJobs: deletedJobIds.length, deletedImages };
    }
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isFile() || referencedFiles.has(entry.name)) {
      continue;
    }

    const filePath = join(uploadsDir, entry.name);

    try {
      const fileStat = await stat(filePath);
      if (fileStat.mtimeMs < cutoff) {
        await unlink(filePath);
        deletedImages++;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }

  return { deletedJobs: deletedJobIds.length, deletedImages };
}
