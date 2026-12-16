import { Module } from '@nestjs/common';
import { FileService } from './file.service';
import { FileController } from './file.controller';
import { ScanQueueModule } from './scan-queue';
import { FileScanWorkerService } from './file-scan.worker';
import { PlatformDatabaseModule } from '../db/platform-database.module';

@Module({
  imports: [ScanQueueModule, PlatformDatabaseModule],
  controllers: [FileController],
  providers: [FileService, FileScanWorkerService],
  exports: [FileService],
})
export class FileModule {}
