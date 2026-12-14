'use client';

/**
 * NOT-003 通知偏好与退订 —— 按 category + channel 管理 enabled。
 *
 * 接线契约：
 *   GET   /merchant/notification-preferences
 *   PATCH /merchant/notification-preferences        （按 category + channel 更新 enabled）
 *   POST  /merchant/notification-preferences/unsubscribe
 *   分类：ORDER / FULFILLMENT / REFUND / SECURITY / MARKETING
 *   渠道：INTERNAL / EMAIL / SMS
 *
 * 硬性约束：
 *  1. SECURITY 类目的任何渠道不可被用户关闭（后端 SECURITY_CHANNEL_REQUIRED 会拒绝），UI 表现为禁用态并说明原因。
 *  2. 真实 EMAIL/SMS 送达属 BLOCKED_EXTERNAL：UI 不得暗示已真实发送，仅表示偏好状态。
 *  3. 所有状态来自服务端；后端未就位时如实显示错误态，不用静态数据冒充。
 */
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { CapabilityBanner } from '@/components/ui/Capability';
import { useApiList } from '@/lib/use-api-list';
import { apiPatch, apiPost, API_PATHS } from '@/lib/api-client';

type Pref = {
  category?: string;
  channel?: string;
  enabled?: boolean;
};

const CATEGORIES = ['ORDER', 'FULFILLMENT', 'REFUND', 'SECURITY', 'MARKETING'] as const;
const CHANNELS = ['INTERNAL', 'EMAIL', 'SMS'] as const;

function isSecurity(p: Pref): boolean {
  return p.category === 'SECURITY';
}

export default function NotificationPreferencesPage() {
  const prefs = useApiList<Pref>(API_PATHS.notificationPreferences.merchant_notification_preferences_get);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const rows = prefs.rows;

  function keyOf(p: Pref): string {
    return `${p.category ?? '?'}:${p.channel ?? '?'}`;
  }

  async function toggle(p: Pref, enabled: boolean) {
    const key = keyOf(p);
    setBusyKey(key);
    try {
      await apiPatch(API_PATHS.notificationPreferences.merchant_notification_preferences_patch, {
        category: p.category,
        channel: p.channel,
        enabled,
      });
      prefs.reload();
    } finally {
      setBusyKey(null);
    }
  }

  async function unsubscribe(p: Pref) {
    const key = keyOf(p);
    setBusyKey(key);
    try {
      await apiPost(API_PATHS.notificationPreferences.merchant_notification_preferences_unsubscribe_post, {
        category: p.category,
        channel: p.channel,
      });
      prefs.reload();
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <>
      <PageHeader
        title="通知偏好与退订（NOT-003）"
        desc="按类目与渠道管理通知开关。SECURITY 类目渠道强制保留，EMAIL/SMS 真实送达属外部阻断。"
        breadcrumb={['商户后台', '设置', '通知偏好']}
        actions={<Badge tone="amber">BLOCKED_EXTERNAL · 真实送达</Badge>}
      />
      <CapabilityBanner
        cap="OPS"
        detail="通知偏好与退订为内部状态投影（INTERNAL_SIMULATION）。EMAIL/SMS 真实送达属 BLOCKED_EXTERNAL，本页不代表任何消息已真实投递；SECURITY 类目渠道不可关闭。"
      />

      <Card className="max-w-4xl">
        <CardHeader
          title="类目 × 渠道开关"
          desc="GET /merchant/notification-preferences · 服务端返回的类目/渠道/启用状态"
        />
        <CardBody>
          <ResourceState
            status={prefs.status === 'ready' && rows.length === 0 ? 'empty' : prefs.status}
            error={prefs.error}
            requestId={prefs.requestId ?? undefined}
            onRetry={prefs.reload}
            emptyLabel="服务端未返回任何通知偏好"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-surface-line bg-slate-50/70 text-[11px] text-slate-500">
                    <th className="px-4 py-2.5">类目</th>
                    <th className="px-4 py-2.5">渠道</th>
                    <th className="px-4 py-2.5">状态</th>
                    <th className="px-4 py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p, i) => {
                    const key = keyOf(p);
                    const locked = isSecurity(p);
                    const disabled = locked || busyKey === key;
                    return (
                      <tr key={`${key}-${i}`} className="border-b border-surface-line/70 last:border-0">
                        <td className="px-4 py-3 font-mono text-ink">{p.category ?? '—'}</td>
                        <td className="px-4 py-3 font-mono text-slate-600">{p.channel ?? '—'}</td>
                        <td className="px-4 py-3">
                          {p.enabled ? <Badge tone="green">启用</Badge> : <Badge tone="slate">关闭</Badge>}
                          {locked && <span className="ml-2 text-[11px] text-amber-700">SECURITY 必选</span>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex flex-wrap justify-end gap-2">
                            <AsyncButton
                              size="sm"
                              variant="secondary"
                              disabled={disabled || p.enabled === true}
                              title={locked ? 'SECURITY 类目渠道不可关闭（服务端 SECURITY_CHANNEL_REQUIRED）' : undefined}
                              action={() => toggle(p, true)}
                            >
                              启用
                            </AsyncButton>
                            <AsyncButton
                              size="sm"
                              variant="ghost"
                              disabled={disabled || p.enabled !== true}
                              title={locked ? 'SECURITY 类目渠道不可关闭（服务端 SECURITY_CHANNEL_REQUIRED）' : undefined}
                              action={() => toggle(p, false)}
                            >
                              关闭
                            </AsyncButton>
                            <AsyncButton
                              size="sm"
                              variant="danger"
                              disabled={disabled}
                              title={locked ? 'SECURITY 类目渠道不可退订' : undefined}
                              action={() => unsubscribe(p)}
                            >
                              退订
                            </AsyncButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ResourceState>
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            SECURITY 类目的所有渠道为强制保留，禁用态由服务端 SECURITY_CHANNEL_REQUIRED 约束；
            EMAIL/SMS 仅表示偏好开关，真实送达属 BLOCKED_EXTERNAL，本页不声明任何消息已发送。
          </div>
          <div className="mt-2 text-[11px] leading-5 text-slate-400">
            类目：{CATEGORIES.join(' / ')} · 渠道：{CHANNELS.join(' / ')}。事实来源：/merchant/notification-preferences。
          </div>
        </CardBody>
      </Card>
    </>
  );
}
