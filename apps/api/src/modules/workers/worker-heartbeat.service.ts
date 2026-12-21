import { rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { RedisService } from '../redis/redis.service';

const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_REDIS_TTL_SEC = 30;
const HEARTBEAT_REDIS_KEY = 'health:worker:heartbeat';

@Injectable()
export class WorkerHeartbeatService implements OnModuleInit, OnModuleDestroy {
  private readonly heartbeatFilePath = join(tmpdir(), 'worker-healthy');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly redisService: RedisService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(WorkerHeartbeatService.name);
  }

  async onModuleInit(): Promise<void> {
    await this.writeHeartbeat();
    this.timer = setInterval(() => {
      void this.writeHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);
    this.timer.unref();
  }

  private async writeHeartbeat(): Promise<void> {
    const nowIso = new Date().toISOString();
    try {
      writeFileSync(this.heartbeatFilePath, nowIso, 'utf8');
    } catch (err) {
      this.logger.warn(
        { error: err instanceof Error ? err.message : 'Unknown error', path: this.heartbeatFilePath },
        'Failed to write worker heartbeat file',
      );
    }

    await this.redisService.client
      .set(HEARTBEAT_REDIS_KEY, nowIso, 'EX', HEARTBEAT_REDIS_TTL_SEC)
      .catch(() => null);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    try {
      rmSync(this.heartbeatFilePath, { force: true });
    } catch {
      // ignore cleanup failures during shutdown
    }

    await this.redisService.client.del(HEARTBEAT_REDIS_KEY).catch(() => null);
  }
}
