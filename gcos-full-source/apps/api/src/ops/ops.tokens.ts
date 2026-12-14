/** DI tokens for the internal-ops ports. No token touches infrastructure/db. */
export const OPS_DISPUTE_REPOSITORY = 'OPS_DISPUTE_REPOSITORY';
export const OPS_DISPUTE_ORDER_BINDING = 'OPS_DISPUTE_ORDER_BINDING';
export const OPS_TICKET_REPOSITORY = 'OPS_TICKET_REPOSITORY';
export const OPS_NOTIFICATION_REPOSITORY = 'OPS_NOTIFICATION_REPOSITORY';
export const OPS_OUTBOX_REPOSITORY = 'OPS_OUTBOX_REPOSITORY';
export const OPS_ADMIN_REPOSITORY = 'OPS_ADMIN_REPOSITORY';
export const OPS_AUDIT_REPOSITORY = 'OPS_AUDIT_REPOSITORY';
export const OPS_NOTIFICATION_SINK = 'OPS_NOTIFICATION_SINK';
/** ADM-006 durable feature-flag repository; intentionally unbound in production. */
export const OPS_FEATURE_FLAG_REPOSITORY = 'OPS_FEATURE_FLAG_REPOSITORY';
