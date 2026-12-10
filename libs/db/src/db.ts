import { Low } from 'lowdb';
import { JSONFile } from 'lowdb/node';
import { join } from 'node:path';
// todo
import { DB_DIR } from '@schedule-parser/shared';
import { mkdir } from 'node:fs/promises';
import { createStatistics, getOrCreateStatistics, Statistics } from '@schedule-parser/shared';
import { Job } from './entities';

// Типы для вашей БД
export interface Data {
  jobs: Record<string, Job>;
  /**
   * Накопленная статистика по удалённым джобам.
   * В старых файлах БД поле может отсутствовать — его создаёт getDb().
   */
  statistics?: Statistics;
}

// Синглтон-экземпляр (с защитой от параллельной инициализации)
let instancePromise: Promise<Low<Data>> | null = null;

async function createDb(): Promise<Low<Data>> {
  // Директория должна существовать до первой записи, иначе lowdb упадёт.
  await mkdir(DB_DIR, { recursive: true });

  // Путь к файлу: указываем относительно CWD
  const file = join(DB_DIR, 'schedule.json');
  const adapter = new JSONFile<Data>(file);

  // Дефолтные данные, если файла нет
  const defaultData: Data = { jobs: {}, statistics: createStatistics() };

  const db = new Low<Data>(adapter, defaultData);
  await db.read();

  // Файлы, созданные до появления статистики, не содержат это поле.
  db.data.jobs ??= {};
  getOrCreateStatistics(db.data);

  return db;
}

export async function getDb(): Promise<Low<Data>> {
  if (!instancePromise) {
    // Ошибку инициализации не кэшируем: следующий вызов попробует снова.
    instancePromise = createDb().catch((error) => {
      instancePromise = null;
      throw error;
    });
  }

  return instancePromise;
}
