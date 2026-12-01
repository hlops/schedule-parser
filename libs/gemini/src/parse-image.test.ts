import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ParsedScheduleDto, ParseJobDto, ParsedScheduleDtoSchema } from '@schedule-parser/shared';
import { parseImage } from './index';
import { Model } from './balancer';
import { PROMPT_TEXT } from './prompt';

// Подменяем только внешние границы: директорию загрузок, окружение и fetch.
// Валидация ответа (ParsedScheduleDtoSchema, Value.Check), сборка payload,
// выбор MIME по расширению и чтение файла — настоящие.

const h = vi.hoisted(() => ({ uploadsDir: '/tmp/opencode/gemini-test-uploads' }));

vi.mock('@schedule-parser/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@schedule-parser/shared')>()),
  UPLOADS_DIR: h.uploadsDir,
}));

// ---------------------------------------------------------------------------

const MODEL: Model = 'gemini-3.5-flash';
const API_KEY = 'test-api-key';
const PROXY_URL = 'http://gemini-proxy.local';

const IMAGE_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6]);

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
          description: 'Урок: Математика',
        },
      ],
    },
  ],
};

const createParseJob = (fileName: string, overrides: Partial<ParseJobDto> = {}): ParseJobDto => ({
  id: 'parse-1',
  fileName,
  type: 'parse',
  status: 'processing',
  startAt: Date.now(),
  parseAttempt: 0,
  ...overrides,
});

let fetchMock: ReturnType<typeof vi.fn>;

/** Валидный ответ Gemini API с одним кандидатом, одним part и JSON-текстом расписания. */
function geminiBody(innerText: string, candidateOverrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    candidates: [
      {
        content: { parts: [{ text: innerText }], role: 'model' },
        finishReason: 'STOP',
        index: 0,
        ...candidateOverrides,
      },
    ],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20, totalTokenCount: 30 },
  });
}

function fetchResponse(opts: { ok?: boolean; status?: number; statusText?: string; body: string }): Response {
  return {
    ok: opts.ok ?? true,
    status: opts.status ?? 200,
    statusText: opts.statusText ?? 'OK',
    text: async () => opts.body,
  } as Response;
}

async function writeUpload(name: string, bytes: Buffer = IMAGE_BYTES): Promise<string> {
  await writeFile(join(h.uploadsDir, name), bytes);
  return name;
}

/** Стандартный успешный мок fetch с валидным расписанием. */
function mockGeminiOk(): void {
  fetchMock.mockResolvedValue(fetchResponse({ body: geminiBody(JSON.stringify(parsedSchedule)) }));
}

function lastFetchCall() {
  const call = fetchMock.mock.calls.at(-1) ?? [];
  return { url: call[0] as string, init: call[1] as RequestInit, body: JSON.parse(call[1].body as string) };
}

// ---------------------------------------------------------------------------

beforeAll(async () => {
  await mkdir(h.uploadsDir, { recursive: true });
});

afterAll(async () => {
  await rm(h.uploadsDir, { recursive: true, force: true });
});

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('GEMINI_API_KEY', API_KEY);
  vi.stubEnv('GEMINI_PROXY_URL', PROXY_URL);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe('parseImage', () => {
  describe('запрос к Gemini', () => {
    it('отправляет POST на ${proxyUrl}/v1beta/models/${model}:generateContent с ключом и payload', async () => {
      const fileName = await writeUpload('schedule.webp');
      mockGeminiOk();
      const job = createParseJob(fileName);

      await parseImage(job, MODEL);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const { url, init, body } = lastFetchCall();

      expect(url).toBe(`${PROXY_URL}/v1beta/models/${MODEL}:generateContent`);
      expect(init.method).toBe('POST');
      expect(init.headers).toEqual({
        'Content-Type': 'application/json',
        'x-goog-api-key': API_KEY,
      });

      // картинка: base64 + mime; рядом промпт
      const parts = body.contents[0].parts;
      expect(parts).toHaveLength(2);
      expect(parts[0].inline_data.mime_type).toBe('image/webp');
      expect(parts[0].inline_data.data).toBe(IMAGE_BYTES.toString('base64'));
      expect(parts[1].text).toBe(PROMPT_TEXT);

      // параметры генерации
      expect(body.generationConfig.responseMimeType).toBe('application/json');
      // TypeBox-символы не сериализуются в JSON, на проводе остаётся чистая JSON-схема
      expect(body.generationConfig.responseJsonSchema).toEqual(JSON.parse(JSON.stringify(ParsedScheduleDtoSchema)));
      expect(body.generationConfig.temperature).toBe(0.1);
      expect(body.generationConfig.maxOutputTokens).toBe(8192);
      expect(body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    });

    it('кодирует картинку из файла в base64', async () => {
      const bytes = Buffer.from('these are not really image bytes, but parseImage does not care');
      const fileName = await writeUpload('raw.png', bytes);
      mockGeminiOk();

      await parseImage(createParseJob(fileName), MODEL);

      expect(lastFetchCall().body.contents[0].parts[0].inline_data.data).toBe(bytes.toString('base64'));
    });

    it('читает файл из UPLOADS_DIR по имени файла джобы', async () => {
      const fileName = await writeUpload('nested-name.jpeg');
      mockGeminiOk();

      await parseImage(createParseJob(fileName), MODEL);

      // файл найден (иначе было бы "Не удалось прочитать файл"), запрос ушёл
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('читает ключ API из env GEMINI_API_KEY и прокси из env GEMINI_PROXY_URL', async () => {
      const fileName = await writeUpload('env.jpg');
      mockGeminiOk();
      vi.stubEnv('GEMINI_API_KEY', 'other-key');
      vi.stubEnv('GEMINI_PROXY_URL', 'http://other-proxy:1234');

      await parseImage(createParseJob(fileName), MODEL);

      const { url, init } = lastFetchCall();
      expect(url.startsWith('http://other-proxy:1234/')).toBe(true);
      expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('other-key');
    });

    it('асинхронно: не резолвится, пока не завершится чтение файла, fetch и response.text()', async () => {
      const fileName = await writeUpload('async.webp');

      let resolveText!: (value: string) => void;
      const textPromise = new Promise<string>((resolve) => {
        resolveText = resolve;
      });
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: () => textPromise,
      } as Response);

      let settled = false;
      const promise = parseImage(createParseJob(fileName), MODEL).then((r) => {
        settled = true;
        return r;
      });

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(settled).toBe(false); // ждём тело ответа

      resolveText(geminiBody(JSON.stringify(parsedSchedule)));
      await expect(promise).resolves.toEqual(parsedSchedule);
      expect(settled).toBe(true);
    });
  });

  describe('MIME-тип по расширению файла', () => {
    it.each([
      ['.jpg', 'image/jpeg'],
      ['.jpeg', 'image/jpeg'],
      ['.png', 'image/png'],
      ['.webp', 'image/webp'],
    ])('%s -> %s', async (ext, mimeType) => {
      const fileName = await writeUpload(`schedule${ext}`);
      mockGeminiOk();

      await parseImage(createParseJob(fileName), MODEL);

      expect(lastFetchCall().body.contents[0].parts[0].inline_data.mime_type).toBe(mimeType);
    });

    it('неподдерживаемый формат (.gif) — ошибка, fetch не вызывается', async () => {
      const fileName = await writeUpload('schedule.gif');
      mockGeminiOk();

      await expect(parseImage(createParseJob(fileName), MODEL)).rejects.toThrow(
        `Неподдерживаемый формат: .gif. Допустимо: .jpg, .jpeg, .png, .webp`
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('файл без расширения — ошибка', async () => {
      const fileName = await writeUpload('schedule');
      mockGeminiOk();

      await expect(parseImage(createParseJob(fileName), MODEL)).rejects.toThrow('Неподдерживаемый формат');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('предусловия', () => {
    it('без GEMINI_API_KEY — "No api key found.", файл и fetch не трогаются', async () => {
      vi.stubEnv('GEMINI_API_KEY', '');
      mockGeminiOk();

      await expect(parseImage(createParseJob('nope.webp'), MODEL)).rejects.toThrow('No api key found.');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('несуществующий файл — "Не удалось прочитать файл", fetch не вызывается', async () => {
      mockGeminiOk();

      await expect(parseImage(createParseJob('definitely-missing.webp'), MODEL)).rejects.toThrow(
        `Не удалось прочитать файл "${join(h.uploadsDir, 'definitely-missing.webp')}"`
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('job.response', () => {
    it('сначала сырая строка, затем распарсенный GeminiResponse; при успехе — объект', async () => {
      const fileName = await writeUpload('resp.webp');
      const body = geminiBody(JSON.stringify(parsedSchedule));
      fetchMock.mockResolvedValue(fetchResponse({ body }));
      const job = createParseJob(fileName);

      await parseImage(job, MODEL);

      expect(job.response).toEqual(JSON.parse(body));
    });

    it('при HTTP-ошибке job.response остаётся сырым текстом ответа', async () => {
      const fileName = await writeUpload('resp-err.webp');
      fetchMock.mockResolvedValue(fetchResponse({ ok: false, status: 503, statusText: 'Service Unavailable', body: 'overloaded' }));
      const job = createParseJob(fileName);

      await expect(parseImage(job, MODEL)).rejects.toThrow();
      expect(job.response).toBe('overloaded');
    });

    it('при невалидном JSON job.response остаётся сырой строкой', async () => {
      const fileName = await writeUpload('resp-badjson.webp');
      fetchMock.mockResolvedValue(fetchResponse({ body: '{not json' }));
      const job = createParseJob(fileName);

      await expect(parseImage(job, MODEL)).rejects.toThrow();
      expect(job.response).toBe('{not json');
    });
  });

  describe('HTTP-ответ', () => {
    it('!response.ok — ошибка "Gemini вернул HTTP <status> <statusText>: <body>"', async () => {
      const fileName = await writeUpload('http-err.webp');
      fetchMock.mockResolvedValue(
        fetchResponse({ ok: false, status: 429, statusText: 'Too Many Requests', body: 'quota exceeded' })
      );

      await expect(parseImage(createParseJob(fileName), MODEL)).rejects.toThrow(
        'Gemini вернул HTTP 429 Too Many Requests: quota exceeded'
      );
    });

    it('невалидный JSON тела ответа — "Gemini вернул невалидный JSON"', async () => {
      const fileName = await writeUpload('bad-json.webp');
      fetchMock.mockResolvedValue(fetchResponse({ body: '<html>not json</html>' }));

      await expect(parseImage(createParseJob(fileName), MODEL)).rejects.toThrow('Gemini вернул невалидный JSON');
    });

    it('пробрасывает ошибку самого fetch', async () => {
      const fileName = await writeUpload('fetch-err.webp');
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      await expect(parseImage(createParseJob(fileName), MODEL)).rejects.toThrow('fetch failed');
    });
  });

  describe('валидация структуры ответа Gemini', () => {
    async function setup(body: string): Promise<ParseJobDto> {
      const fileName = await writeUpload(`v-${Math.random().toString(36).slice(2)}.webp`);
      fetchMock.mockResolvedValue(fetchResponse({ body }));
      return createParseJob(fileName);
    }

    it('candidates отсутствует — "неожиданное кол-во candidates"', async () => {
      const job = await setup(JSON.stringify({ usageMetadata: {} }));
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул неожиданное кол-во candidates');
    });

    it('candidates пуст — "неожиданное кол-во candidates"', async () => {
      const job = await setup(JSON.stringify({ candidates: [] }));
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул неожиданное кол-во candidates');
    });

    it('больше одного кандидата — "неожиданное кол-во candidates"', async () => {
      const one = { content: { parts: [{ text: '{}' }], role: 'model' }, finishReason: 'STOP' };
      const job = await setup(JSON.stringify({ candidates: [one, one] }));
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул неожиданное кол-во candidates');
    });

    it.each(['MAX_TOKENS', 'SAFETY', 'RECITATION', 'OTHER'])(
      'finishReason=%s — "невалидный finishReason"',
      async (finishReason) => {
        const job = await setup(geminiBody(JSON.stringify(parsedSchedule), { finishReason }));
        await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидный finishReason');
      }
    );

    it('finishReason отсутствует — "невалидный finishReason"', async () => {
      const job = await setup(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: '{}' }], role: 'model' } }] })
      );
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидный finishReason');
    });

    it('несколько parts — "неожиданное кол-во parts"', async () => {
      const job = await setup(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: '{}' }, { text: '{}' }], role: 'model' },
              finishReason: 'STOP',
            },
          ],
        })
      );
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул неожиданное кол-во parts');
    });

    it('пустой parts — "неожиданное кол-во parts"', async () => {
      const job = await setup(JSON.stringify({ candidates: [{ content: { parts: [], role: 'model' }, finishReason: 'STOP' }] }));
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул неожиданное кол-во parts');
    });

    it('пустой text в единственном part — "невалидный finishReason"', async () => {
      const job = await setup(geminiBody(''));
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидный finishReason');
    });
  });

  describe('валидация расписания (ParsedScheduleDtoSchema)', () => {
    async function setupSchedule(inner: unknown): Promise<ParseJobDto> {
      const fileName = await writeUpload(`s-${Math.random().toString(36).slice(2)}.webp`);
      const text = typeof inner === 'string' ? inner : JSON.stringify(inner);
      fetchMock.mockResolvedValue(fetchResponse({ body: geminiBody(text) }));
      return createParseJob(fileName);
    }

    it('внутренний текст не JSON — "невалидный json для расписания"', async () => {
      const job = await setupSchedule('это не json');
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидный json для расписания');
    });

    it('JSON не по схеме: date не строка — "невалидное расписание"', async () => {
      const job = await setupSchedule({ date: 12345, classes: [] });
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидное расписание');
    });

    it('JSON не по схеме: нет date — "невалидное расписание"', async () => {
      const job = await setupSchedule({ classes: [] });
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидное расписание');
    });

    it('JSON не по схеме: нет classes — "невалидное расписание"', async () => {
      const job = await setupSchedule({ date: '2026-09-29' });
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидное расписание');
    });

    it('JSON не по схеме: у класса нет events — "невалидное расписание"', async () => {
      const job = await setupSchedule({ date: '2026-09-29', classes: [{ grade: '5А' }] });
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидное расписание');
    });

    it('JSON не по схеме: у события нет обязательных полей — "невалидное расписание"', async () => {
      const job = await setupSchedule({
        date: '2026-09-29',
        classes: [{ grade: '5А', events: [{ summary: 'Математика' }] }],
      });
      await expect(parseImage(job, MODEL)).rejects.toThrow('Gemini вернул невалидное расписание');
    });

    it('корректное расписание возвращается как есть (включая пустые classes и опциональные поля)', async () => {
      const schedule: ParsedScheduleDto = {
        date: '2026-09-29',
        classes: [
          { grade: '5А', events: [] },
          {
            grade: '9Д',
            events: [
              // location/description опциональны
              { summary: 'Физкультура', start_date_time: '2026-09-29T10:00:00', end_date_time: '2026-09-29T10:40:00' },
            ],
          },
        ],
      };
      const job = await setupSchedule(schedule);

      await expect(parseImage(job, MODEL)).resolves.toEqual(schedule);
    });
  });
});
