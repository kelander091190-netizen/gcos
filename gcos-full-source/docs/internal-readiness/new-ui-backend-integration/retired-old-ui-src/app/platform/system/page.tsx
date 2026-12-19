'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  PLATFORM_DEFAULT_MODE_BOUNDARIES,
  SYSTEM_STATUS_NOTICE,
  systemStatusResult,
  type HealthProbeView,
  type HealthReadyView,
} from '../../../lib/system-status-api';
import { platformApi, type PlatformDashboard } from '../../../lib/platform-api';
import { AsyncEmpty, AsyncError, AsyncLoading } from '../../../components/async-state';

interface ProbeState {
  data: HealthProbeView | HealthReadyView | null;
  error: string;
}

const EMPTY_PROBE: ProbeState = { data: null, error: '' };

function probeError(error: { code: string; message: string }): string {
  return `${error.code}: ${error.message}`;
}

function fmtValue(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '无数据';
}

function ProbeCard({ title, state, path }: { title: string; state: ProbeState; path: string }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        <code className="subtle">{path}</code>
      </div>
      <div className="card-body">
        {state.error ? (
          <AsyncError message={state.error} />
        ) : !state.data ? (
          <AsyncEmpty message="无数据" hint="探针未返回可确认的响应" />
        ) : (
          <>
            <p>
              status：<strong>{fmtValue(state.data.status)}</strong>
            </p>
            <p>
              ok：<code>{fmtValue(state.data.ok)}</code>
            </p>
            <p>
              version：<code>{fmtValue(state.data.version)}</code>
            </p>
            <p>
              request_id：<code>{fmtValue(state.data.request_id)}</code>
            </p>
            {'dependencies' in state.data && state.data.dependencies ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>依赖</th>
                      <th>探针结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(state.data.dependencies).map(([name, value]) => (
                      <tr key={name}>
                        <td>
                          <code>{name}</code>
                        </td>
                        <td>{fmtValue(value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <p className="subtle">该结果仅表示进程探针状态，不构成账务或支付事实。</p>
          </>
        )}
      </div>
    </section>
  );
}

export default function PlatformSystemPage() {
  const [live, setLive] = useState<ProbeState>(EMPTY_PROBE);
  const [ready, setReady] = useState<ProbeState>(EMPTY_PROBE);
  const [dashboard, setDashboard] = useState<PlatformDashboard | null>(null);
  const [dashboardError, setDashboardError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    const [liveResult, readyResult, dashboardResult] = await Promise.all([
      systemStatusResult.live(),
      systemStatusResult.ready(),
      platformApi.dashboard(),
    ]);
    setLive(
      liveResult.ok
        ? { data: liveResult.data, error: '' }
        : { data: null, error: probeError(liveResult.error) },
    );
    setReady(
      readyResult.ok
        ? { data: readyResult.data, error: '' }
        : { data: null, error: probeError(readyResult.error) },
    );
    if (dashboardResult.ok) {
      setDashboard(dashboardResult.data);
      setDashboardError('');
    } else {
      setDashboard(null);
      setDashboardError(probeError(dashboardResult.error));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, reload]);

  return (
    <div>
      <div className="ui-page-head">
        <div>
          <h1>系统状态（只读）</h1>
          <p className="muted">进程健康探针与服务端已确认的默认模式边界；不含余额与资金操作</p>
        </div>
        <button
          className="btn btn-outline btn-sm"
          type="button"
          onClick={() => setReload((n) => n + 1)}
        >
          刷新
        </button>
      </div>

      <div className="alert alert-amber">{SYSTEM_STATUS_NOTICE}</div>
      <div className="alert alert-info">
        所有业务状态均来自服务端已存在的只读接口与服务端 RBAC；本页不做前端权限兜底，接口拒绝时显示
        “无数据 / 需权限”。
      </div>

      {loading ? <AsyncLoading label="系统状态加载中…" /> : null}

      {!loading ? (
        <>
          <section className="card">
            <div className="card-head">
              <h2>默认模式（服务端返回值）</h2>
              <code className="subtle">/platform/dashboard</code>
            </div>
            <div className="card-body">
              {dashboardError ? (
                <AsyncError message={dashboardError} />
              ) : !dashboard ? (
                <AsyncEmpty message="无数据 / 需权限" hint="未取得 platform/dashboard 返回值" />
              ) : (
                <>
                  <p>
                    payment_mode：<strong>{dashboard.payment_mode || '无数据'}</strong>
                  </p>
                  <p className="subtle">{dashboard.payment_notice || '接口未提供说明'}</p>
                  <p className="subtle">
                    Mock 支付订单计数仅用于说明模拟范围，不代表真实平台收入。
                  </p>
                </>
              )}
            </div>
          </section>

          <div style={{ height: 20 }} />

          <div className="platform-two-col">
            <ProbeCard title="Liveness 探针" state={live} path="/health/live" />
            <ProbeCard title="Readiness 探针" state={ready} path="/health/ready" />
          </div>

          <div style={{ height: 20 }} />

          <section className="card">
            <div className="card-head">
              <h2>Mock / NOOP 边界（源码声明）</h2>
            </div>
            <div className="card-body">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>项目</th>
                      <th>默认值</th>
                      <th>边界说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PLATFORM_DEFAULT_MODE_BOUNDARIES.map((b) => (
                      <tr key={b.key}>
                        <td>{b.key}</td>
                        <td>
                          <code>{b.value}</code>
                        </td>
                        <td>{b.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="subtle" style={{ marginTop: 12 }}>
                本表为源码层声明的边界，不作为运行时状态断言；实际值以服务端只读接口返回为准。
              </p>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
