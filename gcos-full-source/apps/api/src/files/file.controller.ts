import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import { FileService } from './file.service';
import { ConfirmUploadDto, CreateUploadDto } from './file.dto';

@ApiTags('File')
@Controller('files')
@UseGuards(SessionGuard)
export class FileController {
  constructor(private readonly files: FileService) {}

  @Post('upload-intent')
  @ApiOperation({
    operationId: 'fileCreateUploadIntent',
    summary: 'Create a presigned upload intent',
  })
  async uploadIntent(@Body() dto: CreateUploadDto, @Req() req: Request) {
    const data = await this.files.createUploadIntent(req.auth!.userId, req.auth!.tenantId, dto);
    return ok(data, req.requestId);
  }

  @Post(':id/confirm')
  @ApiOperation({
    operationId: 'fileConfirmUpload',
    summary: 'Confirm an upload after server verification',
  })
  async confirm(@Param('id') id: string, @Body() dto: ConfirmUploadDto, @Req() req: Request) {
    const data = await this.files.confirmUpload(req.auth!.userId, req.auth!.tenantId, id, dto);
    return ok(data, req.requestId);
  }

  @Get()
  @ApiOperation({ operationId: 'fileListMine', summary: 'List files of current tenant' })
  async list(@Req() req: Request) {
    const data = await this.files.list(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  @Get(':id')
  @ApiOperation({ operationId: 'fileGet', summary: 'Get file metadata' })
  async get(@Param('id') id: string, @Req() req: Request) {
    const data = await this.files.getOwned(req.auth!.userId, req.auth!.tenantId, id);
    return ok(data, req.requestId);
  }

  @Get(':id/download-url')
  @RequireHighRiskStepUp('identity_document_access')
  @ApiOperation({
    operationId: 'fileDownloadUrl',
    summary: 'Get a presigned download URL after authorization',
  })
  async downloadUrl(@Param('id') id: string, @Req() req: Request) {
    const data = await this.files.getDownloadUrl(req.auth!.userId, req.auth!.tenantId, id, {
      role: req.auth!.role,
      requestId: req.requestId,
    });
    return ok(data, req.requestId);
  }

  @Post(':id/rescan')
  @ApiOperation({
    operationId: 'fileRescan',
    summary: 'Re-scan an isolated file (new upload attempt)',
  })
  async rescan(@Param('id') id: string, @Req() req: Request) {
    const data = await this.files.rescan(req.auth!.userId, req.auth!.tenantId, id);
    return ok(data, req.requestId);
  }
}
