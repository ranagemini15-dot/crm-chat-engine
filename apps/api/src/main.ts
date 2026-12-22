import { type INestApplicationContext, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { type AppRole, resolveAppRole, shouldRunHttp } from './common/app-role.util';
import { isCorsOriginAllowed } from './common/cors.util';

const SHUTDOWN_TIMEOUT_MS = 25_000;

function registerGracefulShutdown(app: INestApplicationContext, role: AppRole): void {
  const logger = app.get(Logger);
  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    logger.log({ signal, role }, 'Graceful shutdown initiated');
    const forceExitTimer = setTimeout(() => {
      logger.error({ signal, role, timeoutMs: SHUTDOWN_TIMEOUT_MS }, 'Forced shutdown after timeout');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExitTimer.unref();

    try {
      await app.close();
      clearTimeout(forceExitTimer);
      logger.log({ signal, role }, 'Graceful shutdown completed');
      process.exit(0);
    } catch (err) {
      clearTimeout(forceExitTimer);
      logger.error(
        { signal, role, error: err instanceof Error ? err.message : String(err) },
        'Error during graceful shutdown',
      );
      process.exit(1);
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

async function bootstrap(): Promise<void> {
  const role = resolveAppRole();

  if (!shouldRunHttp(role)) {
    const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
    const logger = app.get(Logger);
    app.useLogger(logger);
    await app.init();
    registerGracefulShutdown(app, role);
    logger.log({ role }, 'Worker process started (no HTTP port exposed)');
    return;
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.set('trust proxy', 1);
  app.useBodyParser('json', {
    limit: '15mb',
    verify: (req: { rawBody?: Buffer }, _res: unknown, buf: Buffer) => {
      req.rawBody = Buffer.from(buf);
    },
  });
  app.useBodyParser('urlencoded', { extended: true, limit: '15mb' });
  app.enableCors(
    (
      req: Request,
      callback: (err: Error | null, options: { origin: boolean; credentials: boolean }) => void,
    ) => {
      const path = req.path || req.originalUrl || '';
      // Public embeddable webchat widget enforces per-widget allowedOrigins in WidgetPublicController
      if (path.startsWith('/api/v1/widget/')) {
        callback(null, { origin: true, credentials: false });
        return;
      }
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      if (isCorsOriginAllowed(origin)) {
        callback(null, { origin: true, credentials: true });
        return;
      }
      callback(new Error(`Origin tidak diizinkan oleh CORS: ${origin ?? 'unknown'}`), {
        origin: false,
        credentials: false,
      });
    },
  );
  app.useLogger(logger);
  app.setGlobalPrefix('api/v1', {
    exclude: ['c/:logId'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  registerGracefulShutdown(app, role);
  const port = Number(process.env.API_PORT || 3001);
  await app.listen(port);
  logger.log({ role, port }, 'API process started');
}

void bootstrap();
