import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { PlatformService } from './platform.service';
import { PlatformAuditQueryService } from './platform-audit-query.service';
import { PlatformGuard, RequirePlatform } from './platform.guard';
import { MerchantStatusDto } from './platform.dto';
import { CategoryPolicyAdminService, CategoryStatus } from './category-policy.service';
import { hashToken } from '../auth/crypto';
import { PLATFORM_SESSION_COOKIE } from './platform.guard';

/**
 * Platform API. Class-level guard requires a valid platform session; each
 * route declares the MINIMUM permission bit it needs. All data comes from
 * SECURITY DEFINER functions that re-validate the caller on every call.
 */
@ApiTags('Platform')
@Controller('platform')
@UseGuards(PlatformGuard)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly auditQuery: PlatformAuditQueryService,
    private readonly categoryPolicies: CategoryPolicyAdminService,
  ) {}

  private tokenHash(req: Request): string {
    return hashToken((req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string);
  }

  @Get('category-policies')
  @RequirePlatform('platform:product:read')
  @ApiOperation({ operationId: 'platformCategoryPolicies', summary: 'List product category admission policies' })
  async listCategoryPolicies(@Req() req: Request) {
    return ok(await this.categoryPolicies.list(), req.requestId);
  }

  @Get('category-policies/:code')
  @RequirePlatform('platform:product:read')
  @ApiOperation({ operationId: 'platformCategoryPolicyDetail', summary: 'Get one category policy' })
  async categoryPolicyDetail(@Param('code') code: string, @Req() req: Request) {
    return ok(await this.categoryPolicies.get(code), req.requestId);
  }

  @Post('category-policies/:code')
  @RequirePlatform('platform:merchant:suspend')
  @ApiOperation({ operationId: 'platformCategoryPolicyUpdate', summary: 'Audited category policy update' })
  async categoryPolicyUpdate(
    @Param('code') code: string,
    @Body() dto: { status: CategoryStatus; policyVersion: string; reason: string },
    @Req() req: Request,
  ) {
    const cookie = (req.cookies?.['gcos_platform_session'] ?? '') as string;
    const data = await this.categoryPolicies.update(
      code, dto.status, dto.policyVersion, dto.reason, cookie,
    );
    return ok(data, req.requestId);
  }

  @Get('dashboard')
  @RequirePlatform('platform:dashboard:read')
  @ApiOperation({
    operationId: 'platformDashboard',
    summary: 'Platform operations dashboard (Mock Payment)',
  })
  async dashboard(@Req() req: Request) {
    return ok(await this.platform.dashboard(this.tokenHash(req)), req.requestId);
  }

  @Get('merchants')
  @RequirePlatform('platform:merchant:read')
  @ApiOperation({ operationId: 'platformMerchants', summary: 'List/search merchants' })
  async merchants(@Query('search') search: string, @Req() req: Request) {
    return ok(await this.platform.merchants(this.tokenHash(req), search ?? ''), req.requestId);
  }

  @Get('merchants/:id')
  @RequirePlatform('platform:merchant:read')
  @ApiOperation({
    operationId: 'platformMerchantDetail',
    summary: 'Merchant detail + related data',
  })
  async merchantDetail(@Param('id') id: string, @Req() req: Request) {
    return ok(await this.platform.merchantDetail(this.tokenHash(req), id), req.requestId);
  }

  @Post('merchants/:id/status')
  @RequirePlatform('platform:merchant:suspend')
  @ApiOperation({ operationId: 'platformMerchantStatus', summary: 'Set merchant status (audited)' })
  async setStatus(@Param('id') id: string, @Body() dto: MerchantStatusDto, @Req() req: Request) {
    await this.platform.verifyStepUp(req.platform!.userId, dto.confirmPassword);
    const data = await this.platform.setTenantStatus(
      this.tokenHash(req),
      id,
      dto.status,
      dto.reason,
    );
    return ok(data, req.requestId);
  }

  @Get('stores')
  @RequirePlatform('platform:store:read')
  @ApiOperation({ operationId: 'platformStores', summary: 'List stores (read-only)' })
  async stores(@Req() req: Request) {
    return ok(await this.platform.stores(this.tokenHash(req)), req.requestId);
  }

  @Get('products')
  @RequirePlatform('platform:product:read')
  @ApiOperation({ operationId: 'platformProducts', summary: 'List products (read-only)' })
  async products(@Req() req: Request) {
    return ok(await this.platform.products(this.tokenHash(req)), req.requestId);
  }

  @Get('orders')
  @RequirePlatform('platform:order:read')
  @ApiOperation({
    operationId: 'platformOrders',
    summary: 'Query orders (read-only, Mock Payment)',
  })
  async orders(@Query('status') status: string, @Req() req: Request) {
    return ok(await this.platform.orders(this.tokenHash(req), status ?? ''), req.requestId);
  }

  @Get('audit')
  @RequirePlatform('platform:audit:read')
  @ApiOperation({ operationId: 'platformAudit', summary: 'List audit log (append-only)' })
  async audit(
    @Query('limit') limit: string,
    @Query('offset') offset: string,
    @Query('sort') sort: string,
    @Query('actionType') actionType: string,
    @Query('targetType') targetType: string,
    @Query('actorRole') actorRole: string,
    @Query('result') result: string,
    @Query('targetId') targetId: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Req() req: Request,
  ) {
    // The authoritative DEFINER function still enforces the platform permission
    // and owns the row set/bound. Conditional predicates are applied server-side
    // by PlatformAuditQueryService; no filter is trusted from the browser to
    // widen access beyond what the function already returned.
    // Fetch the largest bounded authoritative window (the DEFINER function
    // clamps 1..500), then filter and truncate to the caller's limit so that
    // conditional queries are not starved by pre-filter truncation.
    const raw = await this.platform.audit(this.tokenHash(req), 500);
    const filtered = this.auditQuery.filter(raw, {
      limit: Number(limit) || 100,
      offset,
      sort,
      actionType,
      targetType,
      actorRole,
      result,
      targetId,
      from,
      to,
    });
    return ok(filtered, req.requestId);
  }
}
