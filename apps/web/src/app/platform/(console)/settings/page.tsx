'use client';

/** 平台设置：GET/PUT /platform/ops/settings；不再提供演示「保存配置」按钮。 */
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { CapabilityBanner } from '@/components/ui/Capability';
import { ResourceState } from '@/components/ui/ResourceState';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { DataTable, TableRow } from '@/components/ui/DataTable';
import { Tabs } from '@/components/ui/Tabs';
import {
  PlatformProviderPanel,
  PlatformFeeRulesPanel,
  PlatformSubscriptionPanel,
} from '@/components/domain/PlatformCapabilityPanels';
import { apiPut, API_PATHS, endpoint } from '@/lib/api-client';
import { useApiList } from '@/lib/use-api-list';

type Setting = { key: string; value: string; updatedAt?: string; updatedBy?: string };

export default function SettingsPage() {
  const settings = useApiList<Setting>(API_PATHS.ops.platform_ops_settings_get);
  const [reason, setReason] = useState('');
  return (
    <>
      <PageHeader
        title="平台设置"
        desc="系统配置来自 GET/PUT /platform/ops/settings；写入需 OWNER 与理由。"
        breadcrumb={['平台后台', '系统', '平台设置']}
        cap="COMMERCIAL"
      />
      <CapabilityBanner
        cap="COMMERCIAL"
        detail="首发 Corridor 的签约主体、Provider、走廊与费率必须先决策；未决策项 system fail closed。真实配置只能由服务端设置端点落库。"
      />
      <Tabs
        items={[
          {
            id: 'settings',
            label: '系统配置',
            content: (
              <Card>
                <CardHeader
                  title="系统配置"
                  desc="键与值完全来自服务端"
                  action={<Badge tone="amber">OWNER only</Badge>}
                />
                <ResourceState
                  status={settings.status}
                  error={settings.error}
                  requestId={settings.requestId ?? undefined}
                  onRetry={settings.reload}
                  emptyLabel="服务端未返回配置项"
                >
                  <DataTable
                    columns={[
                      { key: 'key', label: '键' },
                      { key: 'value', label: '值（服务端返回）' },
                      { key: 'updated', label: '更新信息' },
                      { key: 'action', label: '操作' },
                    ]}
                  >
                    {settings.rows.map((s) => (
                      <TableRow key={s.key}>
                        <td className="px-5 py-3 font-mono text-[12px] text-brand-700">{s.key}</td>
                        <td className="px-5 py-3 font-mono text-[12px] text-ink">{s.value}</td>
                        <td className="px-5 py-3 text-[11px] text-slate-400">
                          {s.updatedBy ?? '—'} · {s.updatedAt ?? '—'}
                        </td>
                        <td className="px-5 py-3">
                          <AsyncButton
                            size="sm"
                            variant="secondary"
                            disabled={reason.trim().length < 3}
                            action={() =>
                              apiPut(
                                endpoint(API_PATHS.ops.platform_ops_settings_key_put, {
                                  key: s.key,
                                }),
                                { value: s.value, reason },
                              )
                            }
                            onSuccess={() => settings.reload()}
                          >
                            保存该键
                          </AsyncButton>
                        </td>
                      </TableRow>
                    ))}
                  </DataTable>
                  <div className="border-t border-surface-line p-4">
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="写入理由（至少 3 字符，写入审计）"
                      className="h-10 w-full max-w-md rounded-lg border border-surface-line px-3 text-sm"
                    />
                  </div>
                </ResourceState>
              </Card>
            ),
          },
          { id: 'providers', label: 'Provider 能力', content: <PlatformProviderPanel /> },
          { id: 'fees', label: '费用规则', content: <PlatformFeeRulesPanel /> },
          { id: 'subscription', label: '订阅管理', content: <PlatformSubscriptionPanel /> },
        ]}
      />
    </>
  );
}
