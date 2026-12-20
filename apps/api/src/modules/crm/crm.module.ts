import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { ExternalApiModule } from '../external-api/external-api.module';
import { ContactJobsService } from './contact-jobs.service';
import { ContactJobsWorker } from './contact-jobs.worker';
import { ContactsController } from './contacts.controller';
import { CtwaCapiService } from './ctwa-capi.service';
import { CtwaCapiWorker } from './ctwa-capi.worker';
import { CommerceController } from './commerce.controller';
import { CommerceService } from './commerce.service';
import { CommerceWorker } from './commerce.worker';
import { CtwaPublicController } from './ctwa-public.controller';
import { CtwaController } from './ctwa.controller';
import { DashboardController } from './dashboard.controller';
import { ExternalLogsController } from './external-logs.controller';
import { LoyaltyController } from './loyalty.controller';
import { OmnichannelController } from './omnichannel.controller';
import { ReportsController } from './reports.controller';
import { SalesDealsController } from './sales-deals.controller';
import { SettingsController } from './settings.controller';
import { SuperAdminController } from './super-admin.controller';
import { UsersController } from './users.controller';
import { WidgetPublicController } from './widget-public.controller';

@Global()
@Module({
  imports: [ExternalApiModule],
  controllers: [
    DashboardController,
    ContactsController,
    SalesDealsController,
    ExternalLogsController,
    SettingsController,
    UsersController,
    CtwaController,
    CtwaPublicController,
    OmnichannelController,
    WidgetPublicController,
    ReportsController,
    CommerceController,
    LoyaltyController,
    SuperAdminController,
  ],
  providers: [
    CryptoService,
    ContactJobsService,
    ContactJobsWorker,
    CtwaCapiService,
    CtwaCapiWorker,
    CommerceService,
    CommerceWorker,
  ],
  exports: [ContactJobsService, CtwaCapiService, CommerceService],
})
export class CrmModule {}
