import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { sessionCookieSecurity } from '../common/deployment-environment';
import { RateLimit } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { AuthService } from './auth.service';
import { ChangeEmailDto, ChangePasswordDto, LoginDto, RegisterDto } from './auth.dto';
import { SessionGuard, SESSION_COOKIE } from './session.guard';

const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private setSessionCookie(res: Response, token: string): void {
    res.cookie(SESSION_COOKIE, token, {
      ...sessionCookieSecurity(),
      path: '/',
      maxAge: COOKIE_MAX_AGE,
    });
  }

  @Post('register')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'auth-register',
    limit: 10,
    windowMs: 60 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({ operationId: 'authRegister', summary: 'Register user + merchant tenant' })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { view, token } = await this.auth.register(dto.email, dto.password, dto.merchantName);
    this.setSessionCookie(res, token);
    return ok(view, req.requestId);
  }

  @Post('login')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'auth-login',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({ operationId: 'authLogin', summary: 'Login with email + password' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { view, token } = await this.auth.login(dto.email, dto.password);
    this.setSessionCookie(res, token);
    return ok(view, req.requestId);
  }

  @Post('logout')
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'authLogout', summary: 'Revoke current session' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.auth!.sessionId);
    res.clearCookie(SESSION_COOKIE, { ...sessionCookieSecurity(), path: '/' });
    return ok({ logged_out: true }, req.requestId);
  }

  @Get('me')
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'authMe', summary: 'Current authenticated identity' })
  async me(@Req() req: Request) {
    const view = await this.auth.me(req.auth!.userId, req.auth!.tenantId);
    return ok(view, req.requestId);
  }

  /**
   * AUTH-006: change login email. Requires an authenticated session and the
   * current password; all existing sessions are revoked on success.
   */
  @Post('email/change')
  @UseGuards(SessionGuard, RateLimitGuard)
  @RateLimit({
    name: 'auth-email-change',
    limit: 5,
    windowMs: 60 * 60 * 1000,
    dimensions: ['principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'authChangeEmail',
    summary: 'Change login email with current-password verification (AUTH-006)',
  })
  async changeEmail(@Body() dto: ChangeEmailDto, @Req() req: Request) {
    const result = await this.auth.changeEmail(
      req.auth!.userId,
      dto.newEmail,
      dto.currentPassword,
      req.requestId,
    );
    return ok(result, req.requestId);
  }

  /**
   * AUTH-006: voluntarily change password. Requires an authenticated session
   * and the current password; all sessions are revoked on success.
   */
  @Post('password/change')
  @UseGuards(SessionGuard, RateLimitGuard)
  @RateLimit({
    name: 'auth-password-change',
    limit: 5,
    windowMs: 60 * 60 * 1000,
    dimensions: ['principal', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'authChangePassword',
    summary: 'Change password with current-password verification (AUTH-006)',
  })
  async changePassword(@Body() dto: ChangePasswordDto, @Req() req: Request) {
    const result = await this.auth.changePassword(
      req.auth!.userId,
      dto.currentPassword,
      dto.newPassword,
      req.requestId,
    );
    return ok(result, req.requestId);
  }
}
