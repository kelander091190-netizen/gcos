import { Body, Controller, ForbiddenException, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { sessionCookieSecurity } from '../common/deployment-environment';
import { RateLimit } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { AccountSecurityService } from '../auth/account-security.service';
import {
  AccountRestrictionService,
  type AppealDecision,
  type RestrictionLevel,
} from '../auth/account-restriction.service';
import { HIGH_RISK_OPERATIONS } from '../auth/mfa-policy';
import {
  StepUpService,
  parseStepUpTarget,
  STEP_UP_TARGET_INVALID,
} from '../auth/step-up.service';
import { apiError } from '../common/api-error';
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
  /** AUDIT-5.1: optional full operation-target declaration for exact binding. */
  @IsOptional() @IsObject() target?: Record<string, unknown>;
}

class MfaRecoveryReviewDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsString() @MaxLength(500) reason!: string;
  @IsOptional() @IsString() @MaxLength(200) evidenceRef?: string;
}

/** AUTH-007: platform imposes an account-level restriction. */
class RestrictAccountDto {
  @IsIn(['LOGIN_BLOCK', 'FEATURE_LIMIT']) level!: RestrictionLevel;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

/** AUTH-007: platform reviews an account-level restriction appeal. */
class ReviewAppealDto {
  @IsIn(['LIFT', 'UPHOLD']) decision!: AppealDecision;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

@ApiTags('Platform / Auth')
@Controller('platform/auth')
export class PlatformAuthController {
  constructor(
    private readonly platform: PlatformService,
    private readonly security: AccountSecurityService,
    private readonly stepUp: StepUpService,
    private readonly restrictions: AccountRestrictionService,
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
  @RateLimit({
    name: 'platform-mfa-step-up-challenge',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @UseGuards(PlatformGuard, RateLimitGuard)
  @ApiOperation({
    operationId: 'platformMfaStepUpChallenge',
    summary: 'Issue an operation-bound platform Step-up ticket after MFA verification',
  })
  async challengeStepUp(@Body() dto: PlatformStepUpChallengeDto, @Req() req: Request) {
    const auth = req.platform!;
    const parsed = parseStepUpTarget(dto.target, dto.operation);
    if (parsed === STEP_UP_TARGET_INVALID) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError('MFA_STEP_UP_TARGET_REQUIRED', 'Malformed step-up operation target', req.requestId),
        ),
      );
    }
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
      parsed,
      parsed !== undefined,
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
  @RateLimit({
    name: 'platform-mfa-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @UseGuards(PlatformGuard, RateLimitGuard)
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

  /** AUTH-007: platform imposes an account-level restriction on a user. */
  @Post('account/:userId/restrict')
  @UseGuards(PlatformGuard)
  @RequirePlatform('platform:merchant:suspend')
  @ApiOperation({
    operationId: 'platformAccountRestrict',
    summary: 'Impose an account-level restriction (AUTH-007)',
  })
  async restrictAccount(
    @Param('userId') userId: string,
    @Body() dto: RestrictAccountDto,
    @Req() req: Request,
  ) {
    const result = await this.restrictions.restrictAccount(
      userId,
      dto.level,
      dto.reason,
      req.platform!.userId,
      req.requestId,
    );
    return ok(result, req.requestId);
  }

  /** AUTH-007: platform reviews an account-level restriction appeal. */
  @Post('account/:userId/appeal/review')
  @UseGuards(PlatformGuard)
  @RequirePlatform('platform:merchant:suspend')
  @ApiOperation({
    operationId: 'platformAccountAppealReview',
    summary: 'Review an account-level restriction appeal (AUTH-007)',
  })
  async reviewAccountAppeal(
    @Param('userId') userId: string,
    @Body() dto: ReviewAppealDto,
    @Req() req: Request,
  ) {
    const result = await this.restrictions.reviewAppeal(
      userId,
      dto.decision,
      dto.reason,
      req.platform!.userId,
      req.requestId,
    );
    return ok(result, req.requestId);
  }

  /** AUTH-007: platform reads the current restriction/appeal state of a user. */
  @Get('account/:userId/restriction/status')
  @UseGuards(PlatformGuard)
  @RequirePlatform('platform:merchant:read')
  @ApiOperation({
    operationId: 'platformAccountRestrictionStatus',
    summary: 'Read account restriction/appeal state (AUTH-007)',
  })
  async accountRestrictionStatus(@Param('userId') userId: string, @Req() req: Request) {
    const data = await this.restrictions.getCurrent(userId, req.requestId);
    return ok(data, req.requestId);
  }
}
