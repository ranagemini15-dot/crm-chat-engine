import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { shouldRunWorkers } from './common/app-role.util';
import {
  TenantContextMiddleware,
  type RequestWithTenant,
} from './common/tenant-context.middleware';
import { DatabaseModule } from './database/database.module';
import { AiAdvisorModule } from './modules/ai-advisor/ai-advisor.module';
import { AiBotsModule } from './modules/ai-bots/ai-bots.module';
import { AuthModule } from './modules/auth/auth.module';
import { BroadcastsModule } from './modules/broadcasts/broadcasts.module';
import { ChannelsModule } from './modules/channels/channels.module';
import { CrmModule } from './modules/crm/crm.module';
import { ExternalApiModule } from './modules/external-api/external-api.module';
import { HealthModule } from './modules/health/health.module';
import { InboxModule } from './modules/inbox/inbox.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { PartnerOffersModule } from './modules/partner-offers/partner-offers.module';
import { RedisModule } from './modules/redis/redis.module';
import { StorageModule } from './modules/storage/storage.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { WorkersModule } from './modules/workers/workers.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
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
    StorageModule,
    AuthModule,
    KnowledgeModule,
    InboxModule,
    AiBotsModule,
    AiAdvisorModule,
    PartnerOffersModule,
    MessagingModule,
    ChannelsModule,
    BroadcastsModule,
    CrmModule,
    ExternalApiModule,
    WebhooksModule,
    HealthModule,
    ...(shouldRunWorkers() ? [WorkersModule] : []),
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantContextMiddleware).forRoutes('{*path}');
  }
}
