import { Body, Controller, Get, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum } from 'class-validator';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { unifiedHttpException } from './unified.errors';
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
 * Notification preference surface. Preferences live in-process by default;
 * no real EMAIL/SMS delivery is performed (BLOCKED_EXTERNAL). SECURITY notices
 * cannot be unsubscribed — the domain function structurally refuses it.
 */
class PreferenceKeyDto {
  @IsEnum(NOTIFICATION_CATEGORIES)
  category!: NotificationCategory;

  @IsEnum(['INTERNAL', 'EMAIL', 'SMS'] as const)
  channel!: NotificationChannel;
}

class UpdatePreferenceDto extends PreferenceKeyDto {
  @IsBoolean()
  enabled!: boolean;
}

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
  constructor(private readonly store: InMemoryNotificationPreferenceStore) {}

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
          note: 'No real EMAIL/SMS is sent in this release.',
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
      const tenantId = req.auth!.tenantId;
      if (dto.category === 'SECURITY' && !dto.enabled) {
        throw new Error('SECURITY_CHANNEL_REQUIRED');
      }
      const current = this.store.get(tenantId, dto.category, dto.channel);
      const updated = this.store.set(tenantId, {
        ...current,
        enabled: dto.enabled,
        unsubscribedAt: dto.enabled ? null : current.unsubscribedAt,
      });
      const decision = canNotify(updated, dto.category, dto.channel);
      return ok({ ...updated, decision: decision.code }, req.requestId);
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
      const tenantId = req.auth!.tenantId;
      const current = this.store.get(tenantId, dto.category, dto.channel);
      const next = applyUnsubscribe(current, new Date().toISOString());
      if (!next) {
        throw new Error('SECURITY_CHANNEL_REQUIRED');
      }
      this.store.set(tenantId, next);
      return ok(
        { ...next, delivery: 'INTERNAL_SIMULATION', note: 'No real message is sent.' },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
