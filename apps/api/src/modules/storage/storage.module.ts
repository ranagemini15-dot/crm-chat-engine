import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../../common/crypto.service';
import { StorageService } from './storage.service';

@Global()
@Module({
  providers: [CryptoService, StorageService],
  exports: [StorageService],
})
export class StorageModule {}
