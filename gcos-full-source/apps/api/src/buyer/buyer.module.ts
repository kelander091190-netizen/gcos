import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CartModule } from '../cart/cart.module';
import { QuoteModule } from '../quote/quote.module';
import { BuyerCartController } from './buyer-cart.controller';
import { BuyerCartOrchestrationService } from './buyer-cart-orchestration.service';
import { BuyerCartRecoveryService } from './buyer-cart-recovery.service';
import { BuyerScopedCartController } from './buyer-scoped-cart.controller';
import { BuyerScopedCartService } from './buyer-scoped-cart.service';
import { BuyerFulfillmentController } from './buyer-fulfillment.controller';
import { BuyerFulfillmentService } from './buyer-fulfillment.service';
import { BuyerOrderResolverService } from './buyer-order-resolver.service';
import { BuyerOrderCenterController } from './buyer-order-center.controller';
import { BuyerOrderCenterService } from './buyer-order-center.service';
import { BuyerCheckoutService } from './buyer-checkout.service';
import {
  BuyerClaimService,
  BUYER_CLAIM_NOTIFIER,
  NoopBuyerClaimNotifier,
} from './buyer-claim.service';
import { BuyerOrderService } from './buyer-order.service';
import { BuyerController } from './buyer.controller';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import { BuyerSessionGuard } from './buyer-session.guard';
import { BuyerSessionService } from './buyer-session.service';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';

@Module({
  // DATABASE_POOL and RateLimitGuard come from globally exported modules;
  // CartService/QuoteService must be imported explicitly for preparation.
  imports: [AuthModule, CartModule, QuoteModule],
  controllers: [
    BuyerController,
    BuyerCartController,
    BuyerScopedCartController,
    BuyerFulfillmentController,
    BuyerOrderCenterController,
  ],
  providers: [
    BuyerCartOrchestrationService,
    BuyerScopedCartService,
    BuyerCartRecoveryService,
    BuyerFulfillmentService,
    BuyerOrderResolverService,
    BuyerOrderCenterService,
    BuyerCookieService,
    BuyerSessionService,
    BuyerClaimService,
    BuyerOrderService,
    BuyerCheckoutService,
    GuestOrderTrustAnchorService,
    BuyerSessionGuard,
    BuyerCsrfGuard,
    { provide: BUYER_CLAIM_NOTIFIER, useClass: NoopBuyerClaimNotifier },
  ],
  exports: [
    BuyerCookieService,
    BuyerSessionService,
    BuyerSessionGuard,
    BuyerCsrfGuard,
    GuestOrderTrustAnchorService,
    BuyerOrderResolverService,
  ],
})
export class BuyerModule {}
