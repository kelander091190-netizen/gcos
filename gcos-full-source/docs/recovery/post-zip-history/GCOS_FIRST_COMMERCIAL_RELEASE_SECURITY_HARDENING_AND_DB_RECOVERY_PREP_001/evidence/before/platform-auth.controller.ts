import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { PlatformService } from './platform.service';
import { PlatformLoginDto } from './platform.dto';
import { PlatformGuard, PLATFORM_SESSION_COOKIE } from './platform.guard';
import { hashToken } from '../auth/crypto';

const COOKIE_MAX_AGE = 12 * 60 * 60 * 1000;

@ApiTags('Platform / Auth')
@Controller('platform/auth')
export class PlatformAuthController {
  constructor(private readonly platform: PlatformService) {}

  private setCookie(res: Response, token: string): void {
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie(PLATFORM_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: COOKIE_MAX_AGE,
    });
  }

  @Post('login')
  @ApiOperation({ operationId: 'platformLogin', summary: 'Platform staff login (separate session)' })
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
    res.clearCookie(PLATFORM_SESSION_COOKIE, { path: '/' });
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
}
