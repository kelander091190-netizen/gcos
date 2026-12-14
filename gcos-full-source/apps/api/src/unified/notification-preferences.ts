export const NOTIFICATION_CATEGORIES = [
  'ORDER',
  'FULFILLMENT',
  'REFUND',
  'SECURITY',
  'MARKETING',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export type NotificationChannel = 'INTERNAL' | 'EMAIL' | 'SMS';

export interface NotificationPreference {
  readonly principalId: string;
  readonly category: NotificationCategory;
  readonly channel: NotificationChannel;
  readonly enabled: boolean;
  readonly unsubscribedAt: string | null;
}

export type NotificationDecisionCode =
  'ALLOW_INTERNAL' | 'ALLOW' | 'DISABLED' | 'UNSUBSCRIBED' | 'SECURITY_CHANNEL_REQUIRED';

export interface NotificationDecision {
  readonly code: NotificationDecisionCode;
  readonly allowed: boolean;
}

export function canNotify(
  preference: NotificationPreference,
  category: NotificationCategory,
  channel: NotificationChannel,
): NotificationDecision {
  if (preference.category !== category || preference.channel !== channel) {
    return { code: 'DISABLED', allowed: false };
  }

  if (category === 'SECURITY' && channel !== 'INTERNAL') {
    return { code: 'SECURITY_CHANNEL_REQUIRED', allowed: false };
  }

  if (unsubscribed(preference)) {
    return { code: 'UNSUBSCRIBED', allowed: false };
  }

  return {
    code: channel === 'INTERNAL' ? 'ALLOW_INTERNAL' : 'ALLOW',
    allowed: true,
  };
}

export function unsubscribed(preference: NotificationPreference): boolean {
  return !preference.enabled || preference.unsubscribedAt !== null;
}

export function applyUnsubscribe(
  preference: NotificationPreference,
  at: string,
): NotificationPreference | null {
  if (!Number.isFinite(Date.parse(at)) || preference.category === 'SECURITY') {
    return null;
  }

  return {
    ...preference,
    enabled: false,
    unsubscribedAt: at,
  };
}
