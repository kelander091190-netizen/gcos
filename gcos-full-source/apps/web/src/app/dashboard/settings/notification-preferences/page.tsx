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
 * fail-closed 事实标记（backend-lead 已在所有响应加入，前端必须如实展示）：
 *   persistence:'IN_MEMORY_PROCESS_LOCAL' / persisted:false / volatile:true /
 *   restartLoss:true / deliveryInterception:'NOT_WIRED'
 *
 * 硬性约束：
 *  1. SECURITY 类目渠道不可关闭（后端 SECURITY_CHANNEL_REQUIRED 拒绝），UI 禁用态。
 *  2. EMAIL/SMS 真实送达属 BLOCKED_EXTERNAL：不得暗示已真实发送。
 *  3. 如实展示：偏好仅进程内、重启丢失、未持久化；退订未接入真实发送路径、不保证阻止真实发送。
 *  4. 用 useApiDetail 读取信封级 meta（useApiList 会丢弃），行数据用 pickList 提取。
 */
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { CapabilityBanner } from '@/components/ui/Capability';
import { useApiDetail, pickList } from '@/lib/use-api-list';
import { apiPatch, apiPost, API_PATHS } from '@/lib/api-client';

type Pref = {
  category?: string;
  channel?: string;
  enabled?: boolean;
};

type PrefEnvelope = {
  items?: Pref[];
  preferences?: Pref[];
  rows?: Pref[];
  persistence?: string;
  persisted?: boolean;
  volatile?: boolean;
  restartLoss?: boolean;
  deliveryInterception?: string;
  code?: string;
  status?: string;
  reason?: string;
  [key: string]: unknown;
};

const CATEGORIES = ['ORDER', 'FULFILLMENT', 'REFUND', 'SECURITY', 'MARKETING'] as const;
const CHANNELS = ['INTERNAL', 'EMAIL', 'SMS'] as const;

function isSecurity(p: Pref): boolean {
  return p.category === 'SECURITY';
}

export default function NotificationPreferencesPage() {
  const envelope = useApiDetail<PrefEnvelope>(
    API_PATHS.notificationPreferences.merchant_notification_preferences_get,
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const rows = pickList(envelope.data, ['items', 'preferences', 'rows']) as Pref[];
  const meta = envelope.data ?? {};
  const inMemory = meta.persistence === 'IN_MEMORY_PROCESS_LOCAL' || meta.persisted === false || meta.volatile === true;
  const notWired = meta.deliveryInterception === 'NOT_WIRED';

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
      envelope.reload();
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
      envelope.reload();
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <>
      <PageHeader
        title="通知偏好与退订（NOT-003）"
        desc="按类目与渠道管理通知开关。当前仅进程内保存，未接入真实发送路径。"
        breadcrumb={['商户后台', '设置', '通知偏好']}
        actions={
          <>
            <Badge tone="amber">IN_MEMORY_PROCESS_LOCAL</Badge>
            <Badge tone="red">BLOCKED_EXTERNAL · 真实送达</Badge>
          </>
        }
      />
      <CapabilityBanner
        cap="OPS"
        detail="通知偏好当前为 IN_MEMORY_PROCESS_LOCAL（persisted:false / volatile:true / restartLoss:true）：偏好仅保存在进程内、重启丢失、未持久化；deliveryInterception:NOT_WIRED，退订未接入实际通知发送路径，不保证阻止真实发送。EMAIL/SMS 真实送达属 BLOCKED_EXTERNAL；SECURITY 类目渠道不可关闭。"
      />

      <div className="mb-4 max-w-4xl space-y-2">
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <Badge tone="amber">{inMemory ? 'IN_MEMORY_PROCESS_LOCAL' : (meta.persistence ?? 'UNKNOWN')}</Badge>
            {typeof meta.persisted === 'boolean' && <Badge tone="slate">persisted: {String(meta.persisted)}</Badge>}
            {typeof meta.volatile === 'boolean' && <Badge tone="slate">volatile: {String(meta.volatile)}</Badge>}
            {typeof meta.restartLoss === 'boolean' && <Badge tone="slate">restartLoss: {String(meta.restartLoss)}</Badge>}
          </div>
          偏好仅保存在进程内，重启丢失，未持久化；本页开关不写入任何持久存储。
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-800">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <Badge tone="red">{notWired ? 'NOT_WIRED' : (meta.deliveryInterception ?? 'UNKNOWN')}</Badge>
            <Badge tone="slate">deliveryInterception</Badge>
          </div>
          退订当前未接入实际通知发送路径，不保证阻止真实发送；EMAIL/SMS 真实送达属 BLOCKED_EXTERNAL。
        </div>
      </div>

      <Card className="max-w-4xl">
        <CardHeader
          title="类目 × 渠道开关"
          desc="GET /merchant/notification-preferences · 状态来自服务端（进程内投影，不代表真实送达）"
        />
        <CardBody>
          <ResourceState
            status={envelope.status === 'ready' && rows.length === 0 ? 'empty' : envelope.status}
            error={envelope.error}
            requestId={envelope.requestId ?? undefined}
            onRetry={envelope.reload}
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
                              title={locked ? 'SECURITY 类目渠道不可关闭（服务端 SECURITY_CHANNEL_REQUIRED）' : '仅进程内开关，未持久化'}
                              action={() => toggle(p, true)}
                            >
                              启用
                            </AsyncButton>
                            <AsyncButton
                              size="sm"
                              variant="ghost"
                              disabled={disabled || p.enabled !== true}
                              title={locked ? 'SECURITY 类目渠道不可关闭（服务端 SECURITY_CHANNEL_REQUIRED）' : '仅进程内开关，未持久化'}
                              action={() => toggle(p, false)}
                            >
                              关闭
                            </AsyncButton>
                            <AsyncButton
                              size="sm"
                              variant="danger"
                              disabled={disabled}
                              title={locked ? 'SECURITY 类目渠道不可退订' : '未接入真实发送路径，不保证阻止真实发送'}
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
            EMAIL/SMS 仅表示进程内偏好开关，真实送达属 BLOCKED_EXTERNAL，本页不声明任何消息已发送或已被阻止。
          </div>
          <div className="mt-2 text-[11px] leading-5 text-slate-400">
            类目：{CATEGORIES.join(' / ')} · 渠道：{CHANNELS.join(' / ')}。事实来源：/merchant/notification-preferences（信封级 meta 如实透传）。
          </div>
        </CardBody>
      </Card>
    </>
  );
}
