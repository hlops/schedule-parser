import { JobDto } from './jobs';

export interface ImageStatusDto {
  fileName: string;
  startAt?: number;
  states: Record<string, JobDto['status']>;
}
