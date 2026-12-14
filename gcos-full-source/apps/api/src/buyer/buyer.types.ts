/**
 * Buyer identity context. It is deliberately separate from AuthContext:
 * Merchant `req.auth` and Buyer `req.buyer` must never impersonate each other.
 */
export interface BuyerContext {
  readonly buyerSessionId: string;
  readonly buyerRef: string;
  readonly appUserId: string | null;
  readonly emailVerified: boolean;
  readonly riskState: string;
  readonly csrfHash: string;
}

export interface BuyerSessionIssue {
  readonly sessionId: string;
  readonly buyerRef: string;
  readonly token: string;
  readonly csrfToken: string;
  readonly expiresAt: Date;
}

export interface BuyerIdentityLinkView {
  readonly buyerRef: string;
  readonly appUserId: string;
  readonly verifiedAt: string;
  readonly verificationMethod: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      buyer?: BuyerContext;
    }
  }
}
