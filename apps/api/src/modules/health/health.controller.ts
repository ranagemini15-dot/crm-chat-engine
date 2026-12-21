import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { resolveAppRole } from '../../common/app-role.util';
import { DatabaseService } from '../../database/database.service';
import { RedisService } from '../redis/redis.service';

interface ServiceCheck {
  status: 'up' | 'down';
  latencyMs?: number;
  error?: string;
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {}

  @Get('live')
  async checkLiveness(@Res() res: Response): Promise<void> {
    const [postgres, redis] = await Promise.all([this.checkPostgres(), this.checkRedis()]);
    const ok = postgres.status === 'up' && redis.status === 'up';

    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json({
      status: ok ? 'ok' : 'degraded',
      role: resolveAppRole(),
      timestamp: new Date().toISOString(),
      services: {
        postgres,
        redis,
      },
    });
  }

  @Get()
  async check(@Res() res: Response): Promise<void> {
    const [postgres, redis, evolution] = await Promise.all([
      this.checkPostgres(),
      this.checkRedis(),
      this.checkEvolution(),
    ]);

    const allUp = postgres.status === 'up' && redis.status === 'up' && evolution.status === 'up';

    res.status(allUp ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json({
      status: allUp ? 'ok' : 'degraded',
      role: resolveAppRole(),
      timestamp: new Date().toISOString(),
      services: {
        postgres,
        redis,
        evolution,
      },
    });
  }

  private async checkPostgres(): Promise<ServiceCheck> {
    const start = Date.now();
    try {
      await this.databaseService.ping();
      return { status: 'up', latencyMs: Date.now() - start };
    } catch (err) {
      return { status: 'down', error: err instanceof Error ? err.message : 'Unknown error' };
    }
  }

  private async checkRedis(): Promise<ServiceCheck> {
    const start = Date.now();
    try {
      await this.redisService.ping();
      return { status: 'up', latencyMs: Date.now() - start };
    } catch (err) {
      return { status: 'down', error: err instanceof Error ? err.message : 'Unknown error' };
    }
  }

  private async checkEvolution(): Promise<ServiceCheck> {
    const start = Date.now();
    const baseUrl = this.configService.get<string>('EVOLUTION_BASE_URL', 'http://localhost:8080');
    const apiKey = this.configService.get<string>('EVOLUTION_API_KEY', '');

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/instance/fetchInstances`, {
        method: 'GET',
        headers: apiKey ? { apikey: apiKey } : undefined,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        return { status: 'down', error: `HTTP ${response.status}` };
      }

      return { status: 'up', latencyMs: Date.now() - start };
    } catch (err) {
      return { status: 'down', error: err instanceof Error ? err.message : 'Unreachable' };
    }
  }
}
