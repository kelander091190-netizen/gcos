import { Module } from '@nestjs/common';
import { FileService } from './file.service';
import { FileController } from './file.controller';
import { FileQuotaService } from './file-quota.service';
import { FileQuotaController, PlatformCapacityController } from './file-quota.controller';
import { PlatformGuard } from '../platform/platform.guard';
import { ScanQueueModule } from './scan-queue';
import { FileScanWorkerService } from './file-scan.worker';
import { PlatformDatabaseModule } from '../db/platform-database.module';

@Module({
  imports: [ScanQueueModule, PlatformDatabaseModule],
  controllers: [FileQuotaController, PlatformCapacityController, FileController],
  providers: [FileService, FileScanWorkerService, FileQuotaService, PlatformGuard],
  exports: [FileService, FileQuotaService],
})
export class FileModule {}
