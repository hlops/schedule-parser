import { PageQueryDto } from '../common';

export interface JobDto {
  id: string;
  fileName: string;
  type: 'check' | 'parse' | 'schedule' | 'upload';
  status: 'new' | 'processing' | 'pending' | 'done' | 'error';
  error?: string;
  startAt: number;
  finishedAt?: number;
  parent?: string;
}

export type JobsQueryDto = PageQueryDto & Partial<Pick<JobDto, 'fileName' | 'type' | 'status'>>
