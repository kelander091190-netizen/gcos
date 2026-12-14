import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { identityHttpException } from './identity.errors';
import { KycCaseInputDto, NaturalPersonInputDto, PersonRelationshipInputDto } from './identity.dto';
import { IdentityService } from './identity.service';

/**
 * Merchant-side identity relationship and case source APIs.
 * No raw identity document, document number or Provider payload is accepted.
 */
@ApiTags('Merchant Identity')
@Controller('merchant/identity')
@UseGuards(SessionGuard)
export class MerchantIdentityController {
  constructor(private readonly identities: IdentityService) {}

  @Get('binding')
  @ApiOperation({
    operationId: 'merchantIdentityBinding',
    summary: 'Read the internal-simulation merchant entity binding (metadata only)',
  })
  async binding(@Req() req: Request) {
    try {
      const data = await this.identities.getMerchantEntityBinding(
        req.auth!.tenantId,
        req.auth!.role,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('persons')
  @ApiOperation({
    operationId: 'merchantIdentityCreatePerson',
    summary: 'Create KYC natural-person subject',
  })
  async createPerson(@Body() dto: NaturalPersonInputDto, @Req() req: Request) {
    try {
      const data = await this.identities.createNaturalPerson(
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

  @Post('relationships')
  @ApiOperation({
    operationId: 'merchantIdentityCreateRelationship',
    summary: 'Link a person to an entity',
  })
  async createRelationship(@Body() dto: PersonRelationshipInputDto, @Req() req: Request) {
    try {
      const data = await this.identities.createPersonRelationship(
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

  @Get('relationships')
  @ApiOperation({
    operationId: 'merchantIdentityListRelationships',
    summary: 'List own entity-person relationships',
  })
  async relationships(@Req() req: Request) {
    try {
      const data = await this.identities.listRelationships(req.auth!.tenantId, req.auth!.role);
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('cases')
  @ApiOperation({
    operationId: 'merchantIdentityOpenKycCase',
    summary: 'Open an independent KYC case',
  })
  async openKycCase(@Body() dto: KycCaseInputDto, @Req() req: Request) {
    try {
      const data = await this.identities.openKycCase(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto.personId,
        dto.reasonCode,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('cases')
  @ApiOperation({
    operationId: 'merchantIdentityListCases',
    summary: 'List own verification cases',
  })
  async cases(@Req() req: Request) {
    try {
      const data = await this.identities.listCases(req.auth!.tenantId, req.auth!.role);
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('cases/:caseId/history')
  @ApiOperation({
    operationId: 'merchantIdentityCaseHistory',
    summary: 'Append-only verification case history',
  })
  async caseHistory(@Param('caseId') caseId: string, @Req() req: Request) {
    try {
      const data = await this.identities.listCaseHistory(
        req.auth!.tenantId,
        req.auth!.role,
        caseId,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('access-audit')
  @ApiOperation({
    operationId: 'merchantIdentityAccessAudit',
    summary: 'Identity metadata access audit',
  })
  async accessAudit(@Req() req: Request) {
    try {
      const data = await this.identities.listAccessAudit(req.auth!.tenantId, req.auth!.role);
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
