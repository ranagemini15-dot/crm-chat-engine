import { Global, Module } from '@nestjs/common';
import { InboxController } from './inbox.controller';
import { InboxGateway } from './inbox.gateway';

@Global()
@Module({
  controllers: [InboxController],
  providers: [InboxGateway],
  exports: [InboxGateway],
})
export class InboxModule {}
