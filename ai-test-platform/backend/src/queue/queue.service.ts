import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'events';

export type JobType = 'execute-tests' | 'generate-ai' | 'generate-report' | 'generate-script';
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface Job {
  id: string;
  type: JobType;
  status: JobStatus;
  payload: any;
  result?: any;
  error?: string;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  progress: number;
  onProgress?: (progress: number, message: string) => void;
}

@Injectable()
export class QueueService extends EventEmitter implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private jobs = new Map<string, Job>();
  private queue: Job[] = [];
  private running = 0;
  private maxConcurrent: number;
  private handlers = new Map<JobType, (job: Job) => Promise<any>>();
  private processing = false;

  constructor(private config: ConfigService) {
    super();
    this.maxConcurrent = config.get('app.maxConcurrentJobs') || 3;
    this.startProcessing();
  }

  registerHandler(type: JobType, handler: (job: Job) => Promise<any>) {
    this.handlers.set(type, handler);
    this.logger.log(`Handler registered for job type: ${type}`);
  }

  async enqueue(type: JobType, payload: any, onProgress?: (progress: number, message: string) => void): Promise<string> {
    const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const job: Job = {
      id,
      type,
      status: 'pending',
      payload,
      createdAt: new Date(),
      progress: 0,
      onProgress,
    };

    this.jobs.set(id, job);
    this.queue.push(job);
    this.logger.log(`Job enqueued: ${id} (${type})`);
    this.emit('jobQueued', job);
    this.tryProcess();
    return id;
  }

  getJob(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  getJobs(): Job[] {
    return Array.from(this.jobs.values());
  }

  private startProcessing() {
    setInterval(() => this.tryProcess(), 500);
  }

  private tryProcess() {
    while (this.running < this.maxConcurrent && this.queue.length > 0) {
      const job = this.queue.shift();
      if (job && job.status === 'pending') {
        this.processJob(job);
      }
    }
  }

  private async processJob(job: Job) {
    const handler = this.handlers.get(job.type);
    if (!handler) {
      job.status = 'failed';
      job.error = `No handler for job type: ${job.type}`;
      this.logger.error(job.error);
      return;
    }

    job.status = 'running';
    job.startedAt = new Date();
    this.running++;
    this.emit('jobStarted', job);
    this.logger.log(`Job started: ${job.id} (${job.type})`);

    try {
      job.result = await handler(job);
      job.status = 'completed';
      job.progress = 100;
      job.completedAt = new Date();
      this.emit('jobCompleted', job);
      this.logger.log(`Job completed: ${job.id} in ${Date.now() - job.startedAt.getTime()}ms`);
    } catch (error) {
      job.status = 'failed';
      job.error = error.message;
      job.completedAt = new Date();
      this.emit('jobFailed', job);
      this.logger.error(`Job failed: ${job.id} - ${error.message}`);
    } finally {
      this.running--;
      this.tryProcess();
    }
  }

  updateProgress(jobId: string, progress: number, message: string) {
    const job = this.jobs.get(jobId);
    if (job) {
      job.progress = progress;
      if (job.onProgress) job.onProgress(progress, message);
      this.emit('jobProgress', { jobId, progress, message });
    }
  }

  onModuleDestroy() {
    this.queue.length = 0;
    this.removeAllListeners();
  }
}
