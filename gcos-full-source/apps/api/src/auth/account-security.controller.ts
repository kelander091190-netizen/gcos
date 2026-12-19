import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { RateLimit } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { SessionGuard } from './session.guard';
import { AccountSecurityService } from './account-security.service';
import { AccountRestrictionService } from './account-restriction.service';
import { HIGH_RISK_OPERATIONS } from './mfa-policy';
import {
  StepUpService,
  parseStepUpTarget,
  STEP_UP_TARGET_INVALID,
} from './step-up.service';
import { apiError } from '../common/api-error';
import { ForbiddenException } from '@nestjs/common';

class EmailDto {
  @IsEmail() @MaxLength(254) email!: string;
}
class VerifyEmailDto {
  @IsString() @MinLength(20) @MaxLength(100) token!: string;
}
class PasswordResetRequestDto {
  @IsEmail() @MaxLength(254) email!: string;
}
class PasswordResetConfirmDto {
  @IsString() @MinLength(20) @MaxLength(100) token!: string;
  @IsString() @MinLength(8) @MaxLength(128) newPassword!: string;
}
class MfaCodeDto {
  @IsString() @Matches(/^\d{6}$/) code!: string;
}

/**
 * Phase 9: one step-up field accepts either a 6-digit live TOTP or a
 * base64url recovery code. Recovery codes are 12 chars by generation but the
 * upper bound allows future rotations without another DTO change.
 */
class MfaStepUpDto {
  @IsString() @Matches(/^(\d{6}|[0-9A-Za-z_-]{12,128})$/) code!: string;
}

class StepUpChallengeDto {
  @IsIn(HIGH_RISK_OPERATIONS) operation!: (typeof HIGH_RISK_OPERATIONS)[number];
  @IsString() @Matches(/^(\d{6}|[0-9A-Za-z_-]{12,128})$/) code!: string;
  /**
   * Critical request-body params this ticket authorizes. REQUIRED for every
   * operation with a real handler (ENFORCED in high-risk-operation.registry);
   * omission is rejected with MFA_STEP_UP_BINDING_REQUIRED. Only the four
   * NO_REAL_HANDLER operations may omit it (UNBOUND ticket).
   */
  @IsOptional() @IsObject() requestBody?: Record<string, unknown>;
  /** AUDIT-5.1: optional full operation-target declaration for exact binding. */
  @IsOptional() @IsObject() target?: Record<string, unknown>;
}

class MfaRecoveryEmailDto {
  @IsEmail() @MaxLength(254) email!: string;
}

class MfaRecoveryCompleteDto {
  @IsString() @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/) recoveryRequestId!: string;
  @IsString() @MinLength(20) @MaxLength(100) emailToken!: string;
  @IsString() @Matches(/^[0-9A-Za-z_-]{12,128}$/) recoveryCode!: string;
}

/** AUTH-007: account-level restriction appeal. */
class AccountAppealDto {
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

/**
 * Phase-1 AUTH account-security endpoints (AUTH-002/004/005/006/007).
 * Phase 17 P0-01: one-time token delivery is fail-closed. A usable token is
 * surfaced in the HTTP response ONLY when the deployment is explicitly
 * development-like AND `AUTH_TOKEN_SIMULATION_DELIVERY=true` (isolated test/QA
 * only). In production/preproduction/unknown environments the response is
 * SUPPRESSED and carries no token. Anti-enumeration and rate limiting are
 * enforced on every token-issuing endpoint. No real email/SMS is connected.
 */
@ApiTags('Auth/Security')
@Controller('auth')
export class AccountSecurityController {
  constructor(
    private readonly security: AccountSecurityService,
    private readonly stepUp: StepUpService,
    private readonly restrictions: AccountRestrictionService,
  ) {}

  @Post('email-verification/request')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'auth-email-verify-request',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'authEmailVerificationRequest',
    summary: 'Issue email verification token (fail-closed; simulation opt-in only)',
  })
  async requestEmailVerification(@Body() dto: EmailDto, @Req() req: Request) {
    const result = await this.security.issueEmailVerification(dto.email, req.requestId);
    return ok(result, req.requestId);
  }

  @Post('email-verification/confirm')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'auth-email-verify-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'authEmailVerificationConfirm',
    summary: 'Consume email verification token once',
  })
  async confirmEmailVerification(@Body() dto: VerifyEmailDto, @Req() req: Request) {
    const result = await this.security.verifyEmail(dto.token, req.requestId);
    return ok(result, req.requestId);
  }

  @Post('password-reset/request')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'auth-password-reset-request',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'authPasswordResetRequest',
    summary: 'Issue password reset token (fail-closed; simulation opt-in only)',
  })
  async requestPasswordReset(@Body() dto: PasswordResetRequestDto, @Req() req: Request) {
    const result = await this.security.issuePasswordReset(dto.email, req.requestId);
    return ok(result, req.requestId);
  }

  @Post('password-reset/confirm')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'auth-password-reset-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'authPasswordResetConfirm',
    summary: 'Reset password from single-use token',
  })
  async confirmPasswordReset(@Body() dto: PasswordResetConfirmDto, @Req() req: Request) {
    const result = await this.security.resetPassword(dto.token, dto.newPassword, req.requestId);
    return ok(result, req.requestId);
  }

  @Post('mfa/enroll')
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'authMfaEnroll', summary: 'Begin TOTP MFA enrollment' })
  async beginMfa(@Req() req: Request) {
    const result = await this.security.beginMfaEnrollment(req.auth!.userId, req.requestId);
    return ok(result, req.requestId);
  }

  @Post('mfa/confirm')
  @RateLimit({
    name: 'auth-mfa-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  })
  @UseGuards(SessionGuard, RateLimitGuard)
  @ApiOperation({
    operationId: 'authMfaConfirm',
    summary: 'Confirm TOTP and issue recovery codes (shown once)',
  })
  async confirmMfa(@Body() dto: MfaCodeDto, @Req() req: Request) {
    const result = await this.security.confirmMfa(req.auth!.userId, dto.code, req.requestId);
    return ok(result, req.requestId);
  }

  @Post('mfa/unbind')
  @RateLimit({
    name: 'auth-mfa-unbind',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @UseGuards(SessionGuard, RateLimitGuard)
  @ApiOperation({
    operationId: 'authMfaUnbind',
    summary: 'Disable MFA with a live step-up factor (device-loss safe)',
  })
  async unbindMfa(@Body() dto: MfaStepUpDto, @Req() req: Request) {
    const result = await this.security.disableMfa(req.auth!.userId, dto.code, req.requestId);
    return ok(result, req.requestId);
  }

  /**
   * Phase 18 P18-A: issue a short-lived, operation-bound, single-use Step-up
   * ticket after a real MFA factor verification. The ticket is returned only to
   * the authenticated caller and is never persisted in a database.
   */
  @Post('mfa/step-up/challenge')
  @RateLimit({
    name: 'auth-mfa-step-up-challenge',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @UseGuards(SessionGuard, RateLimitGuard)
  @ApiOperation({
    operationId: 'authMfaStepUpChallenge',
    summary: 'Issue an operation-bound merchant Step-up ticket after MFA verification',
  })
  async challengeStepUp(@Body() dto: StepUpChallengeDto, @Req() req: Request) {
    const auth = req.auth!;
    const parsed = parseStepUpTarget(dto.target, dto.operation);
    // A malformed target must not be silently downgraded to an unbound ticket.
    if (parsed === STEP_UP_TARGET_INVALID) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError('MFA_STEP_UP_TARGET_REQUIRED', 'Malformed step-up operation target', req.requestId),
        ),
      );
    }
    const result = await this.stepUp.challenge(
      {
        scope: 'MERCHANT',
        userId: auth.userId,
        role: auth.role,
        sessionKey: auth.sessionId,
        tenantId: auth.tenantId,
      },
      dto.operation,
      dto.code,
      req.requestId,
      dto.requestBody,
      parsed,
      parsed !== undefined, // require exact binding when a target was declared
    );
    return ok(result, req.requestId);
  }

  /**
   * Phase 9 B2: request a device-loss recovery. Email alone NEVER disables MFA.
   * The response is intentionally identical for unknown users; the token is a
   * LOCAL_DELIVERED simulation value and only a digest is persisted.
   */
  @Post('mfa/recovery/request')
  @RateLimit({
    name: 'auth-mfa-recovery-request',
    limit: 3,
    windowMs: 60 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  })
  @UseGuards(RateLimitGuard)
  @ApiOperation({
    operationId: 'authMfaRecoveryRequest',
    summary: 'Request device-loss MFA recovery (manual review)',
  })
  async requestMfaRecovery(@Body() dto: MfaRecoveryEmailDto, @Req() req: Request) {
    const result = await this.security.requestMfaRecovery(dto.email, req.requestId);
    return ok(result, req.requestId);
  }

  /**
   * Phase 9 B2: complete an APPROVED recovery with BOTH the email token and a
   * valid unused recovery code. No platform reviewer can supply either factor.
   */
  @Post('mfa/recovery/complete')
  @RateLimit({
    name: 'auth-mfa-recovery-complete',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @UseGuards(SessionGuard, RateLimitGuard)
  @ApiOperation({
    operationId: 'authMfaRecoveryComplete',
    summary: 'Complete approved device-loss recovery',
  })
  async completeMfaRecovery(@Body() dto: MfaRecoveryCompleteDto, @Req() req: Request) {
    const result = await this.security.completeMfaRecovery(
      req.auth!.userId,
      dto.recoveryRequestId,
      dto.emailToken,
      dto.recoveryCode,
      req.requestId,
    );
    return ok(result, req.requestId);
  }

  /**
   * AUTH-007: current account-level restriction + appeal state.
   * Derived from the append-only security event log; tenant/user from session.
   */
  @Post('account/restriction/status')
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'authAccountRestrictionStatus',
    summary: 'Current account restriction and appeal state (AUTH-007)',
  })
  async accountRestrictionStatus(@Req() req: Request) {
    const data = await this.restrictions.getCurrent(req.auth!.userId, req.requestId);
    return ok(data, req.requestId);
  }

  /** AUTH-007: merchant appeals an active account-level restriction. */
  @Post('account/restriction/appeal')
  @UseGuards(SessionGuard, RateLimitGuard)
  @RateLimit({
    name: 'auth-account-restriction-appeal',
    limit: 5,
    windowMs: 60 * 60 * 1000,
    dimensions: ['principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'authAccountRestrictionAppeal',
    summary: 'Appeal an account-level restriction (AUTH-007)',
  })
  async accountRestrictionAppeal(@Body() dto: AccountAppealDto, @Req() req: Request) {
    const data = await this.restrictions.submitAppeal(
      req.auth!.userId,
      dto.reason,
      req.requestId,
    );
    return ok(data, req.requestId);
  }

  /** AUTH-007: revoke all sessions (forced logout across devices). */
  @Post('sessions/revoke-all')
  @UseGuards(SessionGuard)
  @ApiOperation({
    operationId: 'authSessionsRevokeAll',
    summary: 'Revoke all sessions for current user',
  })
  async revokeAll(@Req() req: Request) {
    const revoked = await this.security.revokeAllSessions(
      req.auth!.userId,
      req.auth!.userId,
      req.requestId,
    );
    return ok({ revoked }, req.requestId);
  }
}
