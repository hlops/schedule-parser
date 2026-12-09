import {
  createImageHasher,
  digestImageHash,
  getImageFilename,
  getImagePath,
  imageMimeTypeError,
  imageTooLargeError,
  isAllowedImageMimeType,
  sendImageJobResponse
} from '../utils/images';
import {
  ImageStatusDto,
  ImageStatusDtoSchema,
  MAX_IMAGE_SIZE_BYTES,
  PageDtoSchema,
  PageQueryDtoSchema,
  UPLOADS_DIR
} from '@schedule-parser/shared';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'stream/promises';
import { createWriteStream } from 'node:fs';
import { getDb } from '@schedule-parser/db';
import { getPage } from '../utils/common';
import { FastifyTypeBox } from '../types';

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Декодирует base64-строку. `Buffer.from(..., 'base64')` не бросает на мусоре
 * (он просто пропускает невалидные символы), поэтому проверяем строку сами.
 */
function decodeBase64Image(value: string): Buffer | null {
  const normalized = value.replace(/\s+/g, '');

  if (!normalized || normalized.length % 4 === 1) {
    return null;
  }

  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');

  if (!BASE64_PATTERN.test(padded)) {
    return null;
  }

  return Buffer.from(padded, 'base64');
}

export default async function(fastify: FastifyTypeBox) {
  fastify.get('/api/images', {
      schema: {
        description: 'returns a list of all the loaded files',
        tags: ['images', 'list'],
        summary: 'get loaded images',
        querystring: PageQueryDtoSchema,
        response: {
          200: PageDtoSchema(ImageStatusDtoSchema)
        }
      }
    }, async request => {
      const { from, pageSize } = request.query;
      const db = await getDb();

      const jobs = Object.values(db.data.jobs).sort((a, b) => (a.startAt ?? Number.MAX_VALUE) - (b.startAt ?? Number.MAX_VALUE));
      const jobsSet = jobs.reduce<Record<string, ImageStatusDto>>((acc, {
        fileName,
        type,
        status,
        startAt
      }) => {
        if (!acc[fileName]) {
          acc[fileName] = {
            fileName,
            states: {},
            startAt
          };
        }

        acc[fileName].states[type] = status;
        return acc;
      }, {});


      return getPage(Object.values(jobsSet).sort((a, b) => (b.startAt ?? Number.MAX_VALUE) - (a.startAt ?? Number.MAX_VALUE)), from, pageSize);
    }
  );

  fastify.post('/api/images/base64', async (request, reply) => {
    const body = request.body as {
      mimeType?: unknown;
      base64Data?: unknown;
    } | null;

    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType : undefined;
    const base64Data = typeof body?.base64Data === 'string' ? body.base64Data : undefined;

    if (!mimeType || !base64Data) {
      return reply.code(400).send({ error: 'Нужны mimeType и base64Data' });
    }

    if (!isAllowedImageMimeType(mimeType)) {
      return reply.code(415).send(imageMimeTypeError(mimeType));
    }

    // Отсекаем заведомо слишком большую строку до декодирования, чтобы не
    // выделять лишнюю память на 30-мегабайтное тело запроса.
    if (base64Data.length > (MAX_IMAGE_SIZE_BYTES * 4) / 3 + 16) {
      return reply.code(413).send(imageTooLargeError());
    }

    const buffer = decodeBase64Image(base64Data);

    if (!buffer || buffer.byteLength === 0) {
      return reply.code(400).send({ error: 'Некорректный base64Data' });
    }

    // Проверяем размер после декодирования
    if (buffer.byteLength > MAX_IMAGE_SIZE_BYTES) {
      return reply.code(413).send(imageTooLargeError());
    }

    const hash = digestImageHash(createImageHasher().update(buffer));
    const fileName = getImageFilename(hash, mimeType);

    // Сохраняем файл: имя строится от хэша, поэтому повторная запись идемпотентна
    try {
      await writeFile(getImagePath(fileName), buffer);
    } catch (err) {
      request.log.error({ err }, 'Не удалось сохранить изображение');
      return reply.code(500).send({ error: 'Не удалось сохранить файл' });
    }

    return sendImageJobResponse(fileName, reply);
  });

  fastify.post('/api/images', async (request, reply) => {
    const data = await request.file();
    if (!data) {
      return reply.code(400).send({ error: 'Файл не передан' });
    }

    if (!isAllowedImageMimeType(data.mimetype)) {
      data.file.resume();
      return reply.code(415).send(imageMimeTypeError(data.mimetype));
    }

    // Считаем хэш на лету, параллельно сохраняя во временный файл
    const hasher = createImageHasher();
    const tmpPath = join(UPLOADS_DIR, `.tmp-${randomUUID()}`);

    try {
      // Дублируем поток: в хэш и в файл
      data.file.on('data', (chunk) => hasher.update(chunk));
      await pipeline(data.file, createWriteStream(tmpPath));
    } catch (err) {
      request.log.error({ err }, 'Ошибка сохранения файла');
      await unlink(tmpPath).catch(console.error);

      if (data.file.truncated || (err as { code?: string })?.code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(413).send(imageTooLargeError());
      }

      return reply.code(500).send({ error: 'Не удалось сохранить файл' });
    }

    if (data.file.truncated) {
      await unlink(tmpPath).catch(console.error);
      return reply.code(413).send(imageTooLargeError());
    }

    const hash = digestImageHash(hasher);
    const fileName = getImageFilename(hash, data.mimetype);
    const imagePath = getImagePath(fileName);

    // Переименовываем tmp → финальное имя (атомарно)
    try {
      await rename(tmpPath, imagePath);
    } catch (err) {
      request.log.error({ err }, 'Не удалось переименовать файл');
      await unlink(tmpPath).catch(console.error);
      return reply.code(500).send({ error: 'Не удалось сохранить файл' });
    }

    return sendImageJobResponse(fileName, reply);
  });
}
