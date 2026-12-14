import { Body, Controller, Get, Inject, Injectable, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn } from 'class-validator';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { UnifiedDomainError, unifiedHttpException } from './unified.errors';
import {
  NOTIFICATION_CATEGORIES,
  applyUnsubscribe,
  canNotify,
  unsubscribed,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationPreference,
} from './notification-preferences';

/**
 * Notification preference surface.
 *
 * AUDIT FIX (GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001):
 * preferences are PROCESS-LOCAL in-memory state only — there is NO persistence
 * repository and set/unsubscribe does NOT intercept real delivery. The domain
 * `canNotify` is NOT wired into NotificationCenterService.enqueue, so changing a
 * preference does not affect actual message sending. Every response now carries
 * an explicit disclosure so this is never mistaken for a real capability.
 * SECURITY notices cannot be unsubscribed (domain refuse path). No real EMAIL/SMS
 * delivery is performed (BLOCKED_EXTERNAL).
 */
const PERSISTENCE_DISCLOSURE = {
  persistence: 'IN_MEMORY_PROCESS_LOCAL',
  persisted: false,
  volatile: true,
  restartLoss: true,
  deliveryInterception: 'NOT_WIRED',
  authoritative: false,
  note: 'Process-local temporary state only: lost on restart, not persisted, and NOT guaranteed to affect real notification delivery (unsubscribe is not wired into NotificationCenterService.enqueue).',
} as const;
class PreferenceKeyDto {
  @IsIn([...NOTIFICATION_CATEGORIES])
  category!: NotificationCategory;

  @IsIn(['INTERNAL', 'EMAIL', 'SMS'] as const)
  channel!: NotificationChannel;
}

class UpdatePreferenceDto extends PreferenceKeyDto {
  @IsBoolean()
  enabled!: boolean;
}

const CHANNELS: readonly string[] = ['INTERNAL', 'EMAIL', 'SMS'];

/**
 * Runtime re-validation independent of decorator metadata emission (some
 * transpilers used by tests do not emit design:paramtypes, so ValidationPipe
 * cannot see the DTO metatype). This is defense-in-depth: an illegal
 * category/channel must never be accepted just because metadata was missing.
 */
function assertValidKey(category: string, channel: string): void {
  if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(category)) {
    throw new UnifiedDomainError('VALIDATION_ERROR', 'INVALID_NOTIFICATION_CATEGORY', 400);
  }
  if (!CHANNELS.includes(channel)) {
    throw new UnifiedDomainError('VALIDATION_ERROR', 'INVALID_NOTIFICATION_CHANNEL', 400);
  }
}

@Injectable()
export class InMemoryNotificationPreferenceStore {
  private readonly rows = new Map<string, NotificationPreference>();

  private key(tenantId: string, category: string, channel: string): string {
    return `${tenantId}::${category}::${channel}`;
  }

  all(tenantId: string): readonly NotificationPreference[] {
    return [...this.rows.values()].filter((row) => row.principalId === tenantId);
  }

  get(
    tenantId: string,
    category: NotificationCategory,
    channel: NotificationChannel,
  ): NotificationPreference {
    const key = this.key(tenantId, category, channel);
    const existing = this.rows.get(key);
    if (existing) return existing;
    const created: NotificationPreference = {
      principalId: tenantId,
      category,
      channel,
      enabled: true,
      unsubscribedAt: null,
    };
    this.rows.set(key, created);
    return created;
  }

  set(tenantId: string, preference: NotificationPreference): NotificationPreference {
    this.rows.set(
      this.key(tenantId, preference.category, preference.channel),
      preference,
    );
    return preference;
  }
}

@ApiTags('Merchant Notification Preferences')
@Controller('merchant/notification-preferences')
@UseGuards(SessionGuard)
export class NotificationPreferencesController {
  constructor(
    @Inject(InMemoryNotificationPreferenceStore)
    private readonly store: InMemoryNotificationPreferenceStore,
  ) {}

  @Get()
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantNotificationPreferencesList',
    summary: 'List notification preferences for the current tenant',
  })
  async list(@Req() req: Request) {
    try {
      const tenantId = req.auth!.tenantId;
      const rows = NOTIFICATION_CATEGORIES.flatMap((category) =>
        (['INTERNAL', 'EMAIL', 'SMS'] as const).map((channel) => {
          const pref = this.store.get(tenantId, category, channel);
          const decision = canNotify(pref, category, channel);
          return {
            ...pref,
            decision: decision.code,
            allowed: decision.allowed,
            unsubscribed: unsubscribed(pref),
          };
        }),
      );
      return ok(
        {
          rows,
          delivery: 'INTERNAL_SIMULATION',
          ...PERSISTENCE_DISCLOSURE,
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Patch()
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantNotificationPreferencesUpdate',
    summary: 'Update one preference (SECURITY cannot be disabled)',
  })
  async update(@Body() dto: UpdatePreferenceDto, @Req() req: Request) {
    try {
      assertValidKey(dto.category, dto.channel);
      const tenantId = req.auth!.tenantId;
      if (dto.category === 'SECURITY' && !dto.enabled) {
        throw new UnifiedDomainError('VALIDATION_ERROR', 'SECURITY_CHANNEL_REQUIRED', 400);
      }
      const current = this.store.get(tenantId, dto.category, dto.channel);
      const updated = this.store.set(tenantId, {
        ...current,
        enabled: dto.enabled,
        unsubscribedAt: dto.enabled ? null : current.unsubscribedAt,
      });
      const decision = canNotify(updated, dto.category, dto.channel);
      return ok(
        { ...updated, decision: decision.code, delivery: 'INTERNAL_SIMULATION', ...PERSISTENCE_DISCLOSURE },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('unsubscribe')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantNotificationPreferencesUnsubscribe',
    summary: 'Unsubscribe one category/channel (SECURITY is refused)',
  })
  async unsubscribe(@Body() dto: PreferenceKeyDto, @Req() req: Request) {
    try {
      assertValidKey(dto.category, dto.channel);
      const tenantId = req.auth!.tenantId;
      const current = this.store.get(tenantId, dto.category, dto.channel);
      // Idempotency: a repeat unsubscribe must preserve the original timestamp
      // instead of minting a fresh one on every call.
      if (!unsubscribed(current)) {
        const next = applyUnsubscribe(current, new Date().toISOString());
        if (!next) {
          throw new UnifiedDomainError('VALIDATION_ERROR', 'SECURITY_CHANNEL_REQUIRED', 400);
        }
        this.store.set(tenantId, next);
      }
      const result = this.store.get(tenantId, dto.category, dto.channel);
      return ok(
        { ...result, delivery: 'INTERNAL_SIMULATION', ...PERSISTENCE_DISCLOSURE },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
