import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AiAdvisorWorker } from '../ai-advisor/ai-advisor.worker';
import { FollowUpSchedulerService } from '../ai-bots/follow-up-scheduler.service';
import { WorkflowExecutionWorker } from '../ai-bots/workflow-execution.worker';
import { BroadcastWorker } from '../broadcasts/broadcast.worker';
import { ChannelHealthMonitorService } from '../channels/channel-health-monitor.service';
import { CommerceWorker } from '../crm/commerce.worker';
import { ContactJobsWorker } from '../crm/contact-jobs.worker';
import { CtwaCapiWorker } from '../crm/ctwa-capi.worker';
import { LoyaltyWorker } from '../crm/loyalty.worker';
import { ReportsWorker } from '../crm/reports.worker';
import { TransactionalWorker } from '../external-api/transactional.worker';
import { InboundWebhookWorker } from '../messaging/inbound-webhook.worker';
import { PartnerOffersWorker } from '../partner-offers/partner-offers.worker';
import { WorkerHeartbeatService } from './worker-heartbeat.service';

@Module({
  imports: [ScheduleModule.forRoot()],
  providers: [
    InboundWebhookWorker,
    BroadcastWorker,
    TransactionalWorker,
    AiAdvisorWorker,
    WorkflowExecutionWorker,
    FollowUpSchedulerService,
    ChannelHealthMonitorService,
    PartnerOffersWorker,
    CommerceWorker,
    ContactJobsWorker,
    CtwaCapiWorker,
    LoyaltyWorker,
    ReportsWorker,
    WorkerHeartbeatService,
  ],
})
export class WorkersModule {}
