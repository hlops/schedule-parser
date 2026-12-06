import { PROMPT_TEXT } from './prompt';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import {
  GeminiResponse,
  ParsedScheduleDto,
  ParsedScheduleDtoSchema,
  ParseJobDto,
  UPLOADS_DIR
} from '@schedule-parser/shared';
import { Value } from '@sinclair/typebox/value';

// todo: вынести в shared
const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
} as const;

export const parseImage = async (job: ParseJobDto): Promise<ParsedScheduleDto> => {
  const filePath = join(UPLOADS_DIR, job.fileName);

  const apiKey = process.env['GEMINI_API_KEY'];
  const proxyUrl = process.env['GEMINI_PROXY_URL']?.replace(/\/+$/, '');

  if (!apiKey) {
    throw new Error('No api key found.');
  }

  if (!proxyUrl) {
    throw new Error('GEMINI_PROXY_URL не задан.');
  }

  const url = `${proxyUrl}/v1beta/models/${job.model}:generateContent`;

  let buffer: Buffer;
  try {
    buffer = await readFile(filePath);
  } catch (err) {
    throw new Error(
      `Не удалось прочитать файл "${filePath}": ${(err as Error).message}`
    );
  }

  const ext = extname(filePath);
  const mimeType = MIME_BY_EXT[ext];
  if (!mimeType) {
    throw new Error(
      `Неподдерживаемый формат: ${ext}. Допустимо: ${Object.keys(MIME_BY_EXT).join(', ')}`
    );
  }

  const base64Data = buffer.toString('base64');
  const payload = {
    contents: [
      {
        parts: [
          { inline_data: { mime_type: mimeType, data: base64Data } },
          { text: PROMPT_TEXT }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: ParsedScheduleDtoSchema,
      temperature: 0.1,
      maxOutputTokens: 8192,
      thinkingConfig: { thinkingBudget: 0 }
    }
  };

  const timeoutCandidate = Number(process.env['GEMINI_TIMEOUT_MS']);
  const timeoutMs = Number.isFinite(timeoutCandidate) && timeoutCandidate > 0
    ? timeoutCandidate
    : 120_000;

  const response: Response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify(payload),
    // Не позволяем джобе зависнуть навсегда, если прокси/Gemini не отвечает.
    signal: AbortSignal.timeout(timeoutMs)
  });

  const text = await response.text();
  job.response = text as any;

  if (!response.ok) {
    throw new Error(
      `Gemini вернул HTTP ${response.status} ${response.statusText}: ${text}`
    );
  }

  let json: GeminiResponse;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(
      `Gemini вернул невалидный JSON: ${(err as Error).message}`
    );
  }
  job.response = json;

  if (json.candidates?.length !== 1) {
    throw new Error(
      `Gemini вернул неожиданное кол-во candidates`
    );
  }

  if (json.candidates[0].finishReason !== 'STOP') {
    throw new Error(
      `Gemini вернул невалидный finishReason`
    );
  }

  if (json.candidates[0].content.parts.length !== 1) {
    throw new Error(
      `Gemini вернул неожиданное кол-во parts`
    );
  }

  if (!json.candidates[0].content.parts[0].text) {
    throw new Error(
      `Gemini вернул невалидный finishReason`
    );
  }

  let schedulerJson;
  try {
    schedulerJson = JSON.parse(json.candidates[0].content.parts[0].text);
  } catch {
    throw new Error(
      `Gemini вернул невалидный json для расписания`
    );
  }

  if (!Value.Check(ParsedScheduleDtoSchema, schedulerJson)) {
    throw new Error(
      `Gemini вернул невалидное расписание`
    );
  }

  return JSON.parse(json.candidates[0].content.parts[0].text);
};

/**
 * Достаёт и валидирует расписание из уже сохранённого ответа Gemini.
 * Нужно для повторного создания schedule-джобы без обращения к Gemini.
 */
export const extractParsedSchedule = (
  response?: string | GeminiResponse
): ParsedScheduleDto | undefined => {
  if (!response || typeof response === 'string') {
    return undefined;
  }

  const text = response.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    return undefined;
  }

  try {
    const json = JSON.parse(text);
    return Value.Check(ParsedScheduleDtoSchema, json) ? json : undefined;
  } catch {
    return undefined;
  }
};

export { geminiBalancer } from './balancer';
export * from './types';
