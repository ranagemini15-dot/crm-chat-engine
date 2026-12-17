import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import {
  TenantContextMiddleware,
  type RequestWithTenant,
} from './common/tenant-context.middleware';
import { DatabaseModule } from './database/database.module';
import { BroadcastsModule } from './modules/broadcasts/broadcasts.module';
import { ChannelsModule } from './modules/channels/channels.module';
import { ExternalApiModule } from './modules/external-api/external-api.module';
import { HealthModule } from './modules/health/health.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { RedisModule } from './modules/redis/redis.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    ScheduleModule.forRoot(),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL || 'info',
        customProps: (req) => {
          const r = req as RequestWithTenant;
          return {
            traceId: r.traceId,
            tenantId: r.tenantId,
          };
        },
      },
    }),
    DatabaseModule,
    RedisModule,
    MessagingModule,
    ChannelsModule,
    BroadcastsModule,
    ExternalApiModule,
    WebhooksModule,
    HealthModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantContextMiddleware).forRoutes('{*path}');
  }
}
