import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { ExternalApiModule } from '../external-api/external-api.module';
import { BrandingController } from './branding.controller';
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
import { DashboardService } from './dashboard.service';
import { ExternalLogsController } from './external-logs.controller';
import { ExternalLoyaltyController } from './external-loyalty.controller';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyService } from './loyalty.service';
import { LoyaltyWorker } from './loyalty.worker';
import { OmnichannelController } from './omnichannel.controller';
import { OmnichannelService } from './omnichannel.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportsWorker } from './reports.worker';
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
    BrandingController,
    UsersController,
    CtwaController,
    CtwaPublicController,
    OmnichannelController,
    WidgetPublicController,
    ReportsController,
    CommerceController,
    LoyaltyController,
    ExternalLoyaltyController,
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
    LoyaltyService,
    LoyaltyWorker,
    ReportsService,
    ReportsWorker,
    DashboardService,
    OmnichannelService,
  ],
  exports: [
    CryptoService,
    ContactJobsService,
    CtwaCapiService,
    CommerceService,
    LoyaltyService,
    ReportsService,
    DashboardService,
    OmnichannelService,
  ],
})
export class CrmModule {}
