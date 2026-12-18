import { Body, Controller, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { sessionCookieSecurity } from '../common/deployment-environment';
import { RateLimit } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { AccountSecurityService } from '../auth/account-security.service';
import { HIGH_RISK_OPERATIONS } from '../auth/mfa-policy';
import { StepUpService } from '../auth/step-up.service';
import { PlatformService } from './platform.service';
import { PlatformLoginDto } from './platform.dto';
import { PlatformGuard, RequirePlatform, PLATFORM_SESSION_COOKIE } from './platform.guard';
import { hashToken } from '../auth/crypto';

const COOKIE_MAX_AGE = 12 * 60 * 60 * 1000;

class PlatformMfaCodeDto {
  @IsString() @Matches(/^\d{6}$/) code!: string;
}

class PlatformStepUpChallengeDto {
  @IsIn(HIGH_RISK_OPERATIONS) operation!: (typeof HIGH_RISK_OPERATIONS)[number];
  @IsString() @Matches(/^(\d{6}|[0-9A-Za-z_-]{12,128})$/) code!: string;
  /** Required for ENFORCED operations; only the NO_REAL_HANDLER allowlist may omit it. */
  @IsOptional() @IsObject() requestBody?: Record<string, unknown>;
}

class MfaRecoveryReviewDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsString() @MaxLength(500) reason!: string;
  @IsOptional() @IsString() @MaxLength(200) evidenceRef?: string;
}

@ApiTags('Platform / Auth')
@Controller('platform/auth')
export class PlatformAuthController {
  constructor(
    private readonly platform: PlatformService,
    private readonly security: AccountSecurityService,
    private readonly stepUp: StepUpService,
  ) {}

  private setCookie(res: Response, token: string): void {
    res.cookie(PLATFORM_SESSION_COOKIE, token, {
      ...sessionCookieSecurity(),
      path: '/',
      maxAge: COOKIE_MAX_AGE,
    });
  }

  @Post('login')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'platform-login',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'platformLogin',
    summary: 'Platform staff login (separate session)',
  })
  async login(
    @Body() dto: PlatformLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { view, token } = await this.platform.login(dto.email, dto.password);
    this.setCookie(res, token);
    return ok(view, req.requestId);
  }

  @Post('logout')
  @UseGuards(PlatformGuard)
  @ApiOperation({ operationId: 'platformLogout', summary: 'Revoke platform session' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string;
    await this.platform.logout(hashToken(token));
    res.clearCookie(PLATFORM_SESSION_COOKIE, { ...sessionCookieSecurity(), path: '/' });
    return ok({ logged_out: true }, req.requestId);
  }

  @Get('me')
  @UseGuards(PlatformGuard)
  @ApiOperation({ operationId: 'platformMe', summary: 'Current platform identity' })
  async me(@Req() req: Request) {
    return ok(
      {
        user_id: req.platform!.userId,
        role: req.platform!.role,
        email: req.platform!.email,
        display_name: req.platform!.displayName,
        permissions: req.platform!.permissions,
      },
      req.requestId,
    );
  }

  /** Phase 18 P18-A: operation-bound platform Step-up ticket after MFA. */
  @Post('mfa/step-up/challenge')
  @UseGuards(PlatformGuard)
  @ApiOperation({
    operationId: 'platformMfaStepUpChallenge',
    summary: 'Issue an operation-bound platform Step-up ticket after MFA verification',
  })
  async challengeStepUp(@Body() dto: PlatformStepUpChallengeDto, @Req() req: Request) {
    const auth = req.platform!;
    const result = await this.stepUp.challenge(
      {
        scope: 'PLATFORM',
        userId: auth.userId,
        role: auth.role,
        sessionKey: hashToken((req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string),
      },
      dto.operation,
      dto.code,
      req.requestId,
      dto.requestBody,
    );
    return ok(result, req.requestId);
  }

  @Post('mfa/enroll')
  @UseGuards(PlatformGuard)
  @ApiOperation({ operationId: 'platformMfaEnroll', summary: 'Begin platform TOTP MFA enrollment' })
  async beginPlatformMfa(@Req() req: Request) {
    const result = await this.security.beginMfaEnrollment(req.platform!.userId, req.requestId);
    return ok(result, req.requestId);
  }

  @Post('mfa/confirm')
  @UseGuards(PlatformGuard)
  @ApiOperation({
    operationId: 'platformMfaConfirm',
    summary: 'Confirm platform TOTP MFA enrollment',
  })
  async confirmPlatformMfa(@Body() dto: PlatformMfaCodeDto, @Req() req: Request) {
    const result = await this.security.confirmMfa(req.platform!.userId, dto.code, req.requestId);
    return ok(result, req.requestId);
  }

  /**
   * Phase 9 B2: separation of duties. Reviewers approve or reject a device-loss
   * request but never receive, reset or supply the user's authentication factors.
   */
  @Post('mfa/recovery/:requestId/review')
  @UseGuards(PlatformGuard)
  @RequirePlatform('platform:account:recovery-approve')
  @ApiOperation({
    operationId: 'platformMfaRecoveryReview',
    summary: 'Approve or reject a device-loss MFA recovery request',
  })
  async reviewMfaRecovery(
    @Param('requestId') requestId: string,
    @Body() dto: MfaRecoveryReviewDto,
    @Req() req: Request,
  ) {
    const result = await this.security.reviewMfaRecovery(
      requestId,
      dto.decision,
      dto.reason,
      dto.evidenceRef,
      req.platform!.userId,
      req.platform!.role,
      req.requestId,
    );
    return ok(result, req.requestId);
  }
}
