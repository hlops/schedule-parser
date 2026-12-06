import { JobDto, ParsedScheduleDto, ParseJobDto } from '@schedule-parser/shared';
import { createJob } from '../job';
import { geminiBalancer, parseImage, RetryDelayError } from '@schedule-parser/gemini';

export const createParseJob = (job: JobDto): ParseJobDto => ({ ...createJob(job, 'parse'), parseAttempt: 0 });

const isRetryDelayError = (error?: unknown): error is RetryDelayError => {
  return Array.isArray((error as RetryDelayError)?.details);
};

const getRetryDelay = (error?: unknown) => {
  if (isRetryDelayError(error)) {
    const retryDelay = error.details.find((item) => item['@type'] === 'type.googleapis.com/google.rpc.RetryInfo')?.retryDelay;
    const seconds = retryDelay ? Number.parseFloat(retryDelay) : Number.NaN;

    return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  }

  return undefined;
};

export const processParseJob = async (job: ParseJobDto): Promise<boolean | ParsedScheduleDto> => {
  const model = geminiBalancer.getAvailableModel();
  if (!model) {
    // Wait for available model.
    job.startAt = geminiBalancer.getNearestAvailableTime();
    return false;
  }

  try {
    job.model = model;
    const json = await parseImage(job);
    geminiBalancer.updateStatistics(model, 'success');
    return json;
  } catch (err) {
    geminiBalancer.updateStatistics(model, 'error', getRetryDelay(err));
    throw err;
  }
};
