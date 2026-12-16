import { Module } from '@nestjs/common';
import { FileService } from './file.service';
import { FileController } from './file.controller';
import { ScanQueueModule } from './scan-queue';
import { FileScanWorkerService } from './file-scan.worker';

@Module({
  imports: [ScanQueueModule],
  controllers: [FileController],
  providers: [FileService, FileScanWorkerService],
  exports: [FileService],
})
export class FileModule {}
