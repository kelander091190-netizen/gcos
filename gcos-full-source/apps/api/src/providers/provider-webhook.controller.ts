import { Controller, Headers, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ProviderWebhookService } from './provider-webhook.service';

/** Provider callback endpoint. Never trusts browser input or raw JSON as authority. */
@ApiTags('Provider Webhooks')
@Controller('provider-webhooks')
export class ProviderWebhookController {
  constructor(private readonly service: ProviderWebhookService) {}

  @Post(':providerId')
  @ApiOperation({
    operationId: 'providerWebhookIngest',
    summary: 'Verify and persist a Provider event',
  })
  async ingest(
    @Param('providerId') providerId: string,
    @Req() req: Request,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<Record<string, unknown>> {
    const raw = (req as Request & { rawBody?: Buffer | string }).rawBody;
    const payload = typeof raw === 'string' ? raw : (raw?.toString('utf8') ?? '');
    const result = await this.service.ingest(providerId, payload, headers);
    return result as unknown as Record<string, unknown>;
  }
}
