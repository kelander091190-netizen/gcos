import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto } from './auth.dto';
import { SessionGuard, SESSION_COOKIE } from './session.guard';

const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private setSessionCookie(res: Response, token: string): void {
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: COOKIE_MAX_AGE,
    });
  }

  @Post('register')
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
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return ok({ logged_out: true }, req.requestId);
  }

  @Get('me')
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'authMe', summary: 'Current authenticated identity' })
  async me(@Req() req: Request) {
    const view = await this.auth.me(req.auth!.userId, req.auth!.tenantId);
    return ok(view, req.requestId);
  }
}
