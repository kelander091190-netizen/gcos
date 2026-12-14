"use client";

/** 团队权限：GET 成员/邀请 + POST 邀请 + PATCH 改角色/移除，全部走真实 API。 */
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge, Button } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { Modal } from "@/components/ui/Modal";
import { Tabs } from "@/components/ui/Tabs";
import { DataTable, TableRow } from "@/components/ui/DataTable";
import { apiPatch, apiPost, API_PATHS, endpoint } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";

type Member = { user_id: string; email: string; role: string; created_at?: string };
type Invitation = { invitation_id: string; email: string; role: string; status: string; created_at?: string };

export default function TeamPage() {
  const members = useApiList<Member>(API_PATHS.merchant.merchant_team_members_get);
  const invites = useApiList<Invitation>(API_PATHS.merchant.merchant_team_invitations_get);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"MERCHANT_STAFF" | "MERCHANT_FINANCE">("MERCHANT_STAFF");
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");

  return (
    <>
      <PageHeader
        title="团队权限"
        desc="成员、角色与邀请。权限判定由服务端角色矩阵执行，前端只发起请求，不模拟权限。"
        breadcrumb={["商户后台", "管理", "团队权限"]}
        actions={<Button onClick={() => setOpen(true)}>邀请成员</Button>}
      />
      {notice && <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50 p-3 text-[12px] text-brand-800">{notice}</div>}
      <Tabs items={[
        {
          id: "members", label: "成员", content: (
            <Card>
              <CardHeader title="当前成员" desc="GET /merchant/team/members" />
              <ResourceState status={members.status} error={members.error} requestId={members.requestId ?? undefined} onRetry={members.reload} emptyLabel="服务端暂无成员">
                <DataTable columns={[{ key: "user", label: "用户" }, { key: "role", label: "角色" }, { key: "created", label: "加入时间" }, { key: "actions", label: "操作" }]}>
                  {members.rows.map((m) => (
                    <TableRow key={m.user_id}>
                      <td className="px-5 py-3"><div className="text-ink">{m.email ?? "—"}</div><div className="font-mono text-[10px] text-slate-400">{m.user_id}</div></td>
                      <td className="px-5 py-3"><Badge tone={m.role === "MERCHANT_OWNER" ? "brand" : "slate"}>{m.role}</Badge></td>
                      <td className="px-5 py-3 text-[11px] text-slate-500">{m.created_at ?? "—"}</td>
                      <td className="px-5 py-3">
                        {m.role === "MERCHANT_OWNER" ? (
                          <span className="text-[11px] text-slate-400">Owner 不可变更</span>
                        ) : (
                          <div className="flex flex-wrap gap-3">
                            {(["MERCHANT_STAFF", "MERCHANT_FINANCE"] as const).filter((r) => r !== m.role).map((r) => (
                              <AsyncButton key={r} size="sm" variant="secondary"
                                action={() => apiPatch(endpoint(API_PATHS.merchant.merchant_team_members_userId_role_patch, { userId: m.user_id }), { role: r })}
                                onSuccess={() => { setNotice(`已将 ${m.email} 角色改为 ${r}`); members.reload(); }}
                              >改为 {r.replace("MERCHANT_", "")}</AsyncButton>
                            ))}
                            <AsyncButton size="sm" variant="danger" confirmText={`确认移除成员 ${m.email}？`}
                              action={() => apiPatch(endpoint(API_PATHS.merchant.merchant_team_members_userId_remove_patch, { userId: m.user_id }))}
                              onSuccess={() => { setNotice(`已移除 ${m.email}`); members.reload(); }}
                            >移除</AsyncButton>
                          </div>
                        )}
                      </td>
                    </TableRow>
                  ))}
                </DataTable>
              </ResourceState>
            </Card>
          ),
        },
        {
          id: "invitations", label: "邀请", content: (
            <Card>
              <CardHeader title="待处理邀请" desc="GET /merchant/team/invitations · 重发/取消为真实写操作" />
              <ResourceState status={invites.status} error={invites.error} requestId={invites.requestId ?? undefined} onRetry={invites.reload} emptyLabel="当前无邀请记录">
                <DataTable columns={[{ key: "email", label: "邮箱" }, { key: "role", label: "角色" }, { key: "status", label: "状态" }, { key: "actions", label: "操作" }]}>
                  {invites.rows.map((i) => (
                    <TableRow key={i.invitation_id}>
                      <td className="px-5 py-3 text-ink">{i.email}</td>
                      <td className="px-5 py-3"><Badge tone="slate">{i.role}</Badge></td>
                      <td className="px-5 py-3">{i.status}</td>
                      <td className="px-5 py-3 flex gap-3">
                        <AsyncButton size="sm" variant="secondary" action={() => apiPost(endpoint(API_PATHS.merchant.merchant_team_invitations_invitationId_resend_post, { invitationId: i.invitation_id }))} onSuccess={() => invites.reload()}>重发</AsyncButton>
                        <AsyncButton size="sm" variant="danger" action={() => apiPatch(endpoint(API_PATHS.merchant.merchant_team_invitations_invitationId_cancel_patch, { invitationId: i.invitation_id }))} onSuccess={() => invites.reload()}>取消</AsyncButton>
                      </td>
                    </TableRow>
                  ))}
                </DataTable>
              </ResourceState>
            </Card>
          ),
        },
      ]} />

      <Modal open={open} onClose={() => setOpen(false)} title="邀请团队成员" footer={<Button variant="secondary" onClick={() => setOpen(false)}>关闭</Button>}>
        <div className="space-y-4">
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">邮箱</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" placeholder="member@example.com" />
          </label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">角色</span>
            <select value={role} onChange={(e) => setRole(e.target.value as typeof role)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm">
              <option value="MERCHANT_STAFF">MERCHANT_STAFF</option>
              <option value="MERCHANT_FINANCE">MERCHANT_FINANCE</option>
            </select>
          </label>
          <AsyncButton action={() => apiPost(API_PATHS.merchant.merchant_team_invitations_post, { email, role })}
            onSuccess={() => { setOpen(false); setEmail(""); setNotice("邀请已提交（POST /merchant/team/invitations）"); invites.reload(); }}>
            发送邀请
          </AsyncButton>
          <CardBody className="rounded-lg bg-amber-50 p-3 text-[11px] text-amber-800">OWNER 不可通过邀请授予；发起权限由服务端 MEMBER_MANAGE 矩阵裁决。</CardBody>
        </div>
      </Modal>
    </>
  );
}
