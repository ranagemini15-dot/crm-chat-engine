import { Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { ContactsController } from './contacts.controller';
import { CtwaPublicController } from './ctwa-public.controller';
import { CtwaController } from './ctwa.controller';
import { DashboardController } from './dashboard.controller';
import { ExternalLogsController } from './external-logs.controller';
import { OmnichannelController } from './omnichannel.controller';
import { ReportsController } from './reports.controller';
import { SalesDealsController } from './sales-deals.controller';
import { SettingsController } from './settings.controller';
import { UsersController } from './users.controller';
import { WidgetPublicController } from './widget-public.controller';

@Module({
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
  ],
  providers: [CryptoService],
})
export class CrmModule {}
