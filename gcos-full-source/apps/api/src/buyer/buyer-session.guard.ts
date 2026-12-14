import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request, Response } from 'express';
import { BUYER_SESSION_COOKIE } from './buyer.constants';
import { BuyerCookieService } from './buyer-cookie.service';
import { buyerHttpException } from './buyer.errors';
import { BuyerSessionService } from './buyer-session.service';

/** Fail-closed Buyer identity guard. It never reads or injects Merchant auth. */
@Injectable()
export class BuyerSessionGuard implements CanActivate {
  constructor(
    private readonly sessions: BuyerSessionService,
    private readonly cookies: BuyerCookieService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const token = (req.cookies?.[BUYER_SESSION_COOKIE] ?? '') as string;
    try {
      const buyer = await this.sessions.resolveSession(token);
      // Explicitly prevent Merchant identity from leaking into Buyer routes.
      req.auth = undefined;
      req.buyer = buyer;
      return true;
    } catch (error) {
      this.cookies.clear(res);
      throw buyerHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
