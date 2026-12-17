import { Module } from '@nestjs/common';
import { ContactsController } from './contacts.controller';
import { DashboardController } from './dashboard.controller';
import { ExternalLogsController } from './external-logs.controller';
import { SalesDealsController } from './sales-deals.controller';

@Module({
  controllers: [
    DashboardController,
    ContactsController,
    SalesDealsController,
    ExternalLogsController,
  ],
})
export class CrmModule {}
