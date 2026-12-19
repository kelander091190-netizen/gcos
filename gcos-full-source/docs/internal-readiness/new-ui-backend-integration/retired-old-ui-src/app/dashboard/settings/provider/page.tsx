'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isOk, logout, me, type Identity } from '../../../../lib/auth-api';
import {
  PROVIDER_READ_ONLY_NOTICE,
  providerStatusResult,
  type CapabilityDescriptor,
  type MerchantProviderAccountView,
  type ProviderBindingView,
  type ProviderCapabilitiesView,
  type ProviderOnboardingStatusView,
  type ProviderReadResult,
} from '../../../../lib/provider-status-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Card, StatusBadge } from '../../../../components/merchant-ui';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../../components/async-state';

interface Section<T> {
  data: T | null;
  error: string;
  noData: boolean;
}

const EMPTY_SECTION = <T,>(): Section<T> => ({ data: null, error: '', noData: false });

function sectionFromResult<T>(result: ProviderReadResult<T>): Section<T> {
  if (result.ok) return { data: result.data, error: '', noData: false };
  return {
    data: null,
    noData: result.noData,
    error: result.noData ? '' : `${result.error.code}: ${result.error.message}`,
  };
}

function fmtTime(iso: string | null): string {
  if (!iso) return '无数据';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN');
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="field-row">
      <span className="muted">{label}</span>
      <span>{value || '无数据'}</span>
    </div>
  );
}

export default function MerchantProviderStatusPage() {
  const router = useRouter();
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [onboarding, setOnboarding] =
    useState<Section<ProviderOnboardingStatusView>>(EMPTY_SECTION<ProviderOnboardingStatusView>());
  const [account, setAccount] =
    useState<Section<MerchantProviderAccountView>>(EMPTY_SECTION<MerchantProviderAccountView>());
  const [binding, setBinding] =
    useState<Section<ProviderBindingView>>(EMPTY_SECTION<ProviderBindingView>());
  const [capabilities, setCapabilities] =
    useState<Section<ProviderCapabilitiesView>>(EMPTY_SECTION<ProviderCapabilitiesView>());
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    const [onboardingResult, accountResult, bindingResult, capabilitiesResult] = await Promise.all([
      providerStatusResult.onboardingStatus(),
      providerStatusResult.account(),
      providerStatusResult.binding(),
      providerStatusResult.capabilities(),
    ]);
    setOnboarding(sectionFromResult(onboardingResult));
    setAccount(sectionFromResult(accountResult));
    setBinding(sectionFromResult(bindingResult));
    setCapabilities(sectionFromResult(capabilitiesResult));
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settings/provider');
        return;
      }
      setIdentity(who.data);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    void load();
  }, [load, reload]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  const hasError = [onboarding, account, binding, capabilities].some((s) => Boolean(s.error));
  const capabilityRows = Object.entries(capabilities.data?.capabilities ?? {});

  return (
    <MerchantShell email={identity?.email ?? ''} role={identity?.role} onLogout={signOut}>
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">Provider 状态（只读）</h1>
          <p className="ui-subtitle">商户 Provider 账户、绑定与能力状态观察</p>
        </div>
        <button
          className="btn btn-outline btn-sm"
          type="button"
          onClick={() => setReload((n) => n + 1)}
        >
          刷新
        </button>
      </div>

      <div className="alert alert-amber">{PROVIDER_READ_ONLY_NOTICE}</div>
      <div className="alert alert-info">
        本页仅调用服务端已存在的只读端点；权限与租户范围由服务端 SessionGuard 判定。无记录时显示
        “未启用 / 无数据 / 需权限”，不做前端兜底填充。
      </div>
      {hasError && (
        <AsyncError
          message="部分只读数据加载失败；其他状态仍可查看。"
          onRetry={() => setReload((n) => n + 1)}
        />
      )}

      {loading ? <AsyncLoading label="Provider 状态加载中…" /> : null}

      {!loading ? (
        <>
          <div className="ui-stat-grid" style={{ marginBottom: 20 }}>
            <Card title="Provider Onboarding 状态">
              {onboarding.error ? (
                <AsyncError message={onboarding.error} />
              ) : onboarding.noData || !onboarding.data ? (
                <AsyncEmpty message="未启用 / 无数据" hint="服务端未返回 provider-status 记录" />
              ) : (
                <>
                  <p>
                    status：
                    <StatusBadge s={onboarding.data.status} />
                  </p>
                  <Row label="statusSource" value={onboarding.data.statusSource} />
                  <Row label="updatedAt" value={fmtTime(onboarding.data.updatedAt)} />
                  <p className="subtle">仅展示值，不授予支付或结算能力。</p>
                </>
              )}
            </Card>

            <Card title="Provider 绑定">
              {binding.error ? (
                <AsyncError message={binding.error} />
              ) : binding.noData || !binding.data ? (
                <AsyncEmpty message="未启用 / 无数据" hint="服务端返回无有效 Provider 绑定" />
              ) : (
                <>
                  <p>
                    status：
                    <StatusBadge s={binding.data.status} />
                  </p>
                  <Row label="bindingId" value={binding.data.bindingId} />
                  <Row label="providerId" value={binding.data.providerId} />
                  <Row label="environment" value={binding.data.environment} />
                  <Row label="providerAccountId" value={binding.data.providerAccountId} />
                  <p className="subtle">环境仅作展示；本页不提供激活、切换或 LIVE 操作。</p>
                </>
              )}
            </Card>
          </div>

          <Card title="Provider 商户账户（无余额字段）">
            {account.error ? (
              <AsyncError message={account.error} />
            ) : account.noData || !account.data ? (
              <AsyncEmpty message="未启用 / 无数据" hint="服务端未返回 provider-account 记录" />
            ) : (
              <div className="form-grid">
                <Row label="providerId" value={account.data.providerId} />
                <Row label="providerAccountId" value={account.data.providerAccountId} />
                <Row label="gcosMerchantId" value={account.data.gcosMerchantId} />
                <Row label="legalEntityType" value={account.data.legalEntityType} />
                <Row label="countryCode" value={account.data.countryCode} />
                <Row label="onboardingStatus" value={account.data.onboardingStatus} />
                <Row label="verificationStatus" value={account.data.verificationStatus} />
                <Row label="paymentActivationStatus" value={account.data.paymentActivationStatus} />
                <Row label="payoutEligibilityStatus" value={account.data.payoutEligibilityStatus} />
                <Row label="providerStatusSource" value={account.data.providerStatusSource} />
                <Row
                  label="restrictedCapability"
                  value={account.data.restrictedCapability ?? '无数据'}
                />
                <Row label="statusReason" value={account.data.statusReason ?? '无数据'} />
                <Row
                  label="providerLastVerifiedAt"
                  value={fmtTime(account.data.providerLastVerifiedAt)}
                />
                <Row label="updatedAt" value={fmtTime(account.data.updatedAt)} />
              </div>
            )}
          </Card>

          <div style={{ height: 20 }} />

          <Card title="能力矩阵（fail-closed 只读）">
            {capabilities.error ? (
              <AsyncError message={capabilities.error} />
            ) : capabilities.noData || !capabilities.data ? (
              <AsyncEmpty message="未启用 / 无数据" hint="服务端未返回 capabilities 记录" />
            ) : capabilityRows.length === 0 ? (
              <AsyncEmpty message="无数据" hint="接口返回空能力集" />
            ) : (
              <>
                <p className="subtle">providerId：{capabilities.data.providerId}</p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>能力</th>
                        <th>状态</th>
                        <th>contractVersion</th>
                        <th>reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {capabilityRows.map(
                        ([name, descriptor]: [string, CapabilityDescriptor | undefined]) => (
                          <tr key={name}>
                            <td>
                              <code>{name}</code>
                            </td>
                            <td>{descriptor?.status ?? 'UNKNOWN'}</td>
                            <td>{descriptor?.contractVersion ?? '无数据'}</td>
                            <td>{descriptor?.reason ?? '—'}</td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          <p className="subtle" style={{ marginTop: 16 }}>
            本接口契约不含余额字段；显示 payoutEligibilityStatus
            仅代表状态标签，不代表可提现金额或资金授权。
          </p>
        </>
      ) : null}
    </MerchantShell>
  );
}
