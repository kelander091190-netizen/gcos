'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, logout, isOk } from '../../../../lib/auth-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Badge, Card, Table, Empty, Toast } from '../../../../components/merchant-ui';
import {
  listTeamMembers,
  listTeamInvitations,
  getTeamPermissions,
  inviteTeamMember,
  resendTeamInvitation,
  cancelTeamInvitation,
  updateTeamMemberRole,
  removeTeamMember,
  type TeamMember,
  type TeamInvitation,
  type TeamPermissions,
} from '../../../../lib/team-api';

const ROLE_LABEL: Record<string, string> = {
  MERCHANT_OWNER: '所有者',
  MERCHANT_STAFF: '运营',
  MERCHANT_FINANCE: '财务',
};

const STATUS_LABEL: Record<string, string> = {
  PENDING: '待接受',
  ACCEPTED: '已接受',
  CANCELLED: '已取消',
  EXPIRED: '已过期',
  REVOKED: '已撤销',
};

/**
 * Merchant team management (Phase 21B+22 Workstream B).
 *
 * Membership is authoritative in PostgreSQL under tenant RLS. Invitations are
 * an INTERNAL_SIMULATION in-process channel: no real email is sent. A token is
 * shown ONLY when the server returns it as LOCAL_DELIVERED; otherwise the UI
 * states that delivery was suppressed. Client-side checks are UX-only; the
 * server MerchantRoleGuard is the real security boundary.
 */
export default function TeamPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string | undefined>();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [perms, setPerms] = useState<TeamPermissions | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'MERCHANT_STAFF' | 'MERCHANT_FINANCE'>(
    'MERCHANT_STAFF',
  );
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const [m, i, p] = await Promise.all([
      listTeamMembers(),
      listTeamInvitations(),
      getTeamPermissions(),
    ]);
    setMembers(m);
    setInvitations(i);
    setPerms(p);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settings/team');
        return;
      }
      setEmail(who.data.email);
      setRole(who.data.role);
      try {
        await reload();
      } catch (e) {
        setToast({ ok: false, text: e instanceof Error ? e.message : '加载失败' });
      }
      setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [router, reload]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  function flash(ok: boolean, text: string) {
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 4000);
  }

  async function act(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await fn();
      await reload();
      flash(true, success);
    } catch (e) {
      flash(false, e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  const canManage = perms?.can_manage_members === true;

  if (loading) {
    return (
      <MerchantShell email="" onLogout={signOut}>
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      </MerchantShell>
    );
  }

  return (
    <MerchantShell email={email} role={role} onLogout={signOut}>
      <Toast msg={toast} />
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">团队成员</h1>
          <p className="ui-subtitle">管理商户成员、角色与邀请（内部模拟邀请，不发送真实邮件）</p>
        </div>
        <div className="ui-head-actions">
          <Badge tone="amber">INTERNAL_SIMULATION</Badge>
        </div>
      </div>

      {!canManage && (
        <Card>
          <p className="muted">
            当前角色（{ROLE_LABEL[perms?.viewer_role ?? ''] ?? '成员'}）无权管理团队。
          </p>
        </Card>
      )}

      <Card title="成员列表">
        {members.length === 0 ? (
          <Empty text="暂无成员" />
        ) : (
          <Table<TeamMember>
            columns={[
              { title: '邮箱', key: 'email' },
              { title: '角色', render: (r) => ROLE_LABEL[r.role] ?? r.role },
              {
                title: '权限',
                render: (r) => <span className="muted">{r.permissions.length} 项</span>,
              },
              {
                title: '操作',
                render: (r) =>
                  canManage && r.role !== 'MERCHANT_OWNER' ? (
                    <span>
                      <select
                        aria-label={`修改 ${r.email} 角色`}
                        defaultValue={r.role}
                        disabled={busy}
                        onChange={(e) =>
                          act(
                            () =>
                              updateTeamMemberRole(
                                r.user_id,
                                e.target.value as 'MERCHANT_STAFF' | 'MERCHANT_FINANCE',
                              ),
                            '角色已更新',
                          )
                        }
                      >
                        <option value="MERCHANT_STAFF">运营</option>
                        <option value="MERCHANT_FINANCE">财务</option>
                      </select>{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => act(() => removeTeamMember(r.user_id), '成员已移除')}
                      >
                        移除
                      </button>
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  ),
              },
            ]}
            rows={members}
          />
        )}
      </Card>

      {canManage && (
        <Card title="邀请成员">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => inviteTeamMember(inviteEmail, inviteRole), '邀请已创建').then(() =>
                setInviteEmail(''),
              );
            }}
          >
            <label>
              邮箱
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="同事的已注册邮箱"
              />
            </label>{' '}
            <label>
              角色
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as 'MERCHANT_STAFF' | 'MERCHANT_FINANCE')
                }
              >
                <option value="MERCHANT_STAFF">运营</option>
                <option value="MERCHANT_FINANCE">财务</option>
              </select>
            </label>{' '}
            <button type="submit" disabled={busy}>
              发送邀请
            </button>
          </form>
          <p className="muted">仅可邀请已注册的账号；所有者角色不可通过邀请授予。</p>
        </Card>
      )}

      <Card title="邀请记录">
        {invitations.length === 0 ? (
          <Empty text="暂无邀请" />
        ) : (
          <Table<TeamInvitation>
            columns={[
              { title: '邮箱', key: 'email' },
              { title: '角色', render: (r) => ROLE_LABEL[r.role] ?? r.role },
              { title: '状态', render: (r) => STATUS_LABEL[r.status] ?? r.status },
              {
                title: '令牌',
                render: (r) =>
                  r.delivery === 'LOCAL_DELIVERED' && r.token ? (
                    <code title="仅内部模拟通道可见">{r.token}</code>
                  ) : (
                    <span className="muted">已抑制（无真实邮件通道）</span>
                  ),
              },
              {
                title: '操作',
                render: (r) =>
                  canManage && r.status === 'PENDING' ? (
                    <span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          act(() => resendTeamInvitation(r.invitation_id), '邀请已重发')
                        }
                      >
                        重发
                      </button>{' '}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          act(() => cancelTeamInvitation(r.invitation_id), '邀请已取消')
                        }
                      >
                        取消
                      </button>
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  ),
              },
            ]}
            rows={invitations}
          />
        )}
      </Card>
    </MerchantShell>
  );
}
