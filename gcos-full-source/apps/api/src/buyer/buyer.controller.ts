import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { RateLimit, resolveClientIp } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { BUYER_SESSION_COOKIE } from './buyer.constants';
import { BuyerDomainError, buyerHttpException } from './buyer.errors';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import {
  BuyerCheckoutDto,
  ClaimConfirmDto,
  ClaimRequestDto,
  CreateBuyerOrderDto,
  CreateBuyerSessionDto,
} from './buyer.dto';
import { BuyerCheckoutService } from './buyer-checkout.service';
import { BuyerClaimService } from './buyer-claim.service';
import { BuyerOrderService } from './buyer-order.service';
import {
  BUYER_CHECKOUT_RATE_LIMIT,
  BUYER_CLAIM_CONFIRM_RATE_LIMIT,
  BUYER_CLAIM_REQUEST_RATE_LIMIT,
  BUYER_ORDER_CREATE_RATE_LIMIT,
} from './buyer.rate-limit';
import { BuyerSessionGuard } from './buyer-session.guard';
import { BuyerSessionService } from './buyer-session.service';
import { assertIdempotencyKey } from '../order/checkout-fingerprint';
import { parseBearerToken } from '../quote/quote-bearer';

@Controller('buyer')
export class BuyerController {
  constructor(
    private readonly sessions: BuyerSessionService,
    private readonly claims: BuyerClaimService,
    private readonly cookies: BuyerCookieService,
    private readonly buyerOrders: BuyerOrderService,
    private readonly checkout: BuyerCheckoutService,
  ) {}

  @Post('session')
  @HttpCode(200)
  async createSession(
    @Body() dto: CreateBuyerSessionDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Record<string, unknown>> {
    const reqId = 'unknown';
    try {
      const issued = await this.sessions.createSession({ email: dto.email });
      this.cookies.setSession(res, issued.token);
      this.cookies.setCsrf(res, issued.csrfToken);
      return {
        buyerRef: issued.buyerRef,
        sessionId: issued.sessionId,
        expiresAt: issued.expiresAt.toISOString(),
        csrfToken: issued.csrfToken,
      };
    } catch (error) {
      throw buyerHttpException(error, reqId);
    }
  }

  @Post('orders')
  @HttpCode(201)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_ORDER_CREATE_RATE_LIMIT)
  async createOrder(
    @Req() req: Request,
    @Body() dto: CreateBuyerOrderDto,
  ): Promise<Record<string, unknown>> {
    try {
      const buyer = req.buyer!;
      // ACCOUNT-BOUNDARY (IR-FIX F-01): buyer.appUserId is SERVER-DERIVED from
      // buyer_session.app_user_id, which is populated ONLY by bindIdentityOnClient
      // after an email-verified claim. It is therefore already a trusted binding
      // and is passed through as the trust anchor's created_app_user_id.
      // BuyerSessionGuard deliberately clears req.auth to keep Merchant identity
      // out of Buyer routes (S1 isolation); requiring a Merchant Session here
      // would both break anonymous guest checkout and pollute the Buyer identity
      // boundary. Merchant tenant/role is NEVER used as Buyer identity.
      const appUserId: string | null = buyer.appUserId;
      const result = await this.buyerOrders.createOrder({
        buyerRef: buyer.buyerRef,
        appUserId,
        storeSlug: dto.storeSlug,
        productId: dto.productId,
        buyerEmail: dto.buyerEmail,
      });
      return result as unknown as Record<string, unknown>;
    } catch (error) {
      throw buyerHttpException(error, req.requestId ?? 'unknown');
    }
  }

  /**
   * D-7 Quote Checkout. Buyer Session + CSRF establish the principal; the
   * Quote credential is carried only in Authorization: Bearer; the business
   * idempotency key is carried only in Idempotency-Key (x-request-id is trace).
   */
  @Post('checkout')
  @HttpCode(200)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_CHECKOUT_RATE_LIMIT)
  async checkoutQuote(
    @Req() req: Request,
    @Body() dto: BuyerCheckoutDto,
    @Headers('authorization') authorization: string | string[] | undefined,
    @Headers('idempotency-key') idempotencyHeader: string | string[] | undefined,
  ): Promise<Record<string, unknown>> {
    const requestId = req.requestId ?? 'unknown';
    try {
      if (typeof idempotencyHeader !== 'string') {
        throw new BuyerDomainError('CHECKOUT_ATTEMPT_INVALID', 'Idempotency-Key is required');
      }
      const idempotencyKey = assertIdempotencyKey(idempotencyHeader);
      const accessToken = parseBearerToken(authorization, requestId);
      const result = await this.checkout.checkout({
        buyer: req.buyer!,
        quoteId: dto.quoteId,
        accessToken,
        idempotencyKey,
        cartId: dto.cartId,
        cartVersion: dto.cartVersion,
        termsVersion: dto.termsVersion,
        regionCode: dto.regionCode,
        requestId,
      });
      // Unified success envelope (handoff contract OkResponse for
      // POST /buyer/checkout). BuyerCheckoutService stays untouched.
      return ok(result, requestId) as unknown as Record<string, unknown>;
    } catch (error) {
      if (error instanceof BuyerDomainError) throw buyerHttpException(error, requestId);
      throw buyerHttpException(error, requestId);
    }
  }

  @Get('session')
  @UseGuards(BuyerSessionGuard)
  current(@Req() req: Request): Record<string, unknown> {
    const buyer = req.buyer!;
    return {
      buyerRef: buyer.buyerRef,
      appUserId: buyer.appUserId,
      emailVerified: buyer.emailVerified,
      riskState: buyer.riskState,
    };
  }

  @Post('session/logout')
  @HttpCode(200)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true }> {
    try {
      await this.sessions.revokeSession(req.buyer!.buyerSessionId, 'LOGOUT', req.buyer!.buyerRef);
      this.cookies.clear(res);
      return { ok: true };
    } catch (error) {
      throw buyerHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('session/rotate')
  @HttpCode(200)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard)
  async rotate(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Record<string, unknown>> {
    try {
      const token = (req.cookies?.[BUYER_SESSION_COOKIE] ?? '') as string;
      const issued = await this.sessions.rotateSession(token);
      this.cookies.setSession(res, issued.token);
      this.cookies.setCsrf(res, issued.csrfToken);
      return {
        buyerRef: issued.buyerRef,
        sessionId: issued.sessionId,
        expiresAt: issued.expiresAt.toISOString(),
        csrfToken: issued.csrfToken,
      };
    } catch (error) {
      throw buyerHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('claim/request')
  @HttpCode(200)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_CLAIM_REQUEST_RATE_LIMIT)
  async requestClaim(
    @Req() req: Request,
    @Body() dto: ClaimRequestDto,
  ): Promise<Record<string, unknown>> {
    try {
      const result = await this.claims.requestClaim({
        buyerRef: req.buyer!.buyerRef,
        orderNo: dto.orderNo,
        email: dto.email,
        ip: resolveClientIp(req),
      });
      return { requestId: result.requestId, expiresAt: result.expiresAt.toISOString() };
    } catch (error) {
      throw buyerHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('claim/:orderNo/confirm')
  @HttpCode(200)
  @UseGuards(BuyerSessionGuard, SessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_CLAIM_CONFIRM_RATE_LIMIT)
  async confirmClaim(
    @Req() req: Request,
    @Param('orderNo') orderNo: string,
    @Body() dto: ClaimConfirmDto,
  ): Promise<Record<string, unknown>> {
    try {
      const buyer = req.buyer!;
      // ACCOUNT-BOUNDARY: a bound Buyer Session may only be confirmed to the
      // same formal app_user. A fresh Guest Principal has appUserId === null.
      // Merchant tenant/role is never used as Buyer account identity.
      if (buyer.appUserId !== null && buyer.appUserId !== req.auth!.userId) {
        throw new BuyerDomainError(
          'BUYER_SESSION_INVALID',
          'Buyer principal is bound to a different account',
        );
      }
      const result = await this.claims.confirmClaim({
        buyerRef: buyer.buyerRef,
        orderNo,
        code: dto.code,
        appUserId: req.auth!.userId,
        ip: resolveClientIp(req),
      });
      return {
        buyerRef: result.buyerRef,
        appUserId: result.appUserId,
        verifiedAt: result.verifiedAt.toISOString(),
      };
    } catch (error) {
      throw buyerHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('identity-links')
  @UseGuards(BuyerSessionGuard, SessionGuard)
  async identityLinks(@Req() req: Request): Promise<Record<string, unknown>> {
    try {
      // ACCOUNT-BOUNDARY: Merchant Session alone must not list Buyer identity.
      // The Buyer Session must exist and already be bound to the same app_user.
      const buyer = req.buyer!;
      if (buyer.appUserId === null || buyer.appUserId !== req.auth!.userId) {
        throw new BuyerDomainError(
          'BUYER_SESSION_INVALID',
          'Active Buyer account binding required',
        );
      }
      const links = await this.sessions.listIdentityLinks(req.auth!.userId);
      return { links };
    } catch (error) {
      throw buyerHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
