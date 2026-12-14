import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { identityHttpException } from './identity.errors';
import { MerchantKybSubmitDto, MerchantKybSupplementDto } from './identity.dto';
import { IdentityService } from './identity.service';

/**
 * Merchant KYB self-service endpoints. The tenant and actor come exclusively
 * from SessionGuard; the client cannot submit tenant_id, role or decision.
 */
@ApiTags('Merchant KYB')
@Controller('merchant/kyb')
@UseGuards(SessionGuard)
export class MerchantKybController {
  constructor(private readonly identities: IdentityService) {}

  @Get('status')
  @ApiOperation({ operationId: 'merchantKybStatus', summary: 'KYB submission and review state' })
  async status(@Req() req: Request) {
    try {
      const data = await this.identities.getKybStatus(req.auth!.tenantId, req.auth!.role);
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('submissions')
  @ApiOperation({
    operationId: 'merchantKybSubmit',
    summary: 'Submit, supplement or resubmit merchant KYB information',
  })
  async submit(@Body() dto: MerchantKybSubmitDto, @Req() req: Request) {
    try {
      const data = await this.identities.submitKyb(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('supplement')
  @ApiOperation({
    operationId: 'merchantKybSupplement',
    summary: 'Supplement KYB information after a needs-info review (internal simulation)',
  })
  async supplement(@Body() dto: MerchantKybSupplementDto, @Req() req: Request) {
    try {
      const data = await this.identities.supplementKyb(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('resubmit')
  @ApiOperation({
    operationId: 'merchantKybResubmit',
    summary: 'Resubmit KYB information from a non-terminal state (internal simulation)',
  })
  async resubmit(@Body() dto: MerchantKybSupplementDto, @Req() req: Request) {
    try {
      const data = await this.identities.resubmitKyb(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('history')
  @ApiOperation({ operationId: 'merchantKybHistory', summary: 'Append-only KYB review history' })
  async history(@Req() req: Request) {
    try {
      const data = await this.identities.getKybHistory(req.auth!.tenantId, req.auth!.role);
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
