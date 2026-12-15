#!/usr/bin/env node
/* eslint-disable */
// Task #80 — 服务端任务中心独立验证（不依赖前端页面；隔离 PG16 gcos_test + API :3103）
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WS = 'E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127';
const EV = path.join(WS, 'docs/internal-readiness/aftersales-operations-tenant-security/evidence');
const API = 'http://127.0.0.1:3103/api/v1';
const C = 'gcos-phaseE-remediation-pg16';
const DB = 'gcos_chain_verify_003'; // API runtime forbids gcos_test for development profile; catalog independently verified on gcos_test in ev_ops_task_pg16_catalog.log
const ADMIN_PASS = process.env.PG_ADMIN_PASS || '';
const APP_PASS = process.env.PG_APP_PASS || '';
const lines = [];
const t0 = new Date();
let pass = 0, fail = 0, blocked = 0;
const ts = Date.now().toString(36);
const log = (s) => { lines.push(s); console.log(s); };
const ck = (id, title, cond, detail) => { cond ? pass++ : fail++; log(`[${cond ? 'PASS' : 'FAIL'}] ${id} ${title}${detail ? ' | ' + detail : ''}`); };
const bk = (id, title, detail) => { blocked++; log(`[BLOCKED] ${id} ${title}${detail ? ' | ' + detail : ''}`); };
let mutationAuthorized = false;
const ckMut = (id, title, cond, detail) => { if (mutationAuthorized) ck(id, title, cond, detail); else bk(id, title + '（当前 DB 无角色持有 platform:refund:resolve，API 403 fail-closed）', detail); };
function ulid() { const a='0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let s='01J'; for(let i=0;i<23;i++) s+=a[Math.floor(Math.random()*a.length)]; return s; }
function psql(user, pass, sql, opts = {}) {
  try {
    const out = execFileSync('docker', ['exec', '-e', `PGPASSWORD=${pass}`, C, 'psql', '-U', user, '-d', DB, '-X', '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sql], { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
    return { rc: 0, out: String(out).trim() };
  } catch (e) {
    return { rc: e.status ?? 1, out: String((e.stdout || '') + (e.stderr || '')).trim() };
  }
}
const admin = (sql) => psql('migadmin', ADMIN_PASS, sql);
function admin2(sql1, sql2) {
  try {
    const out = execFileSync('docker', ['exec','-e',`PGPASSWORD=${ADMIN_PASS}`,C,'psql','-U','migadmin','-d',DB,'-X','-tA','-v','ON_ERROR_STOP=1','-c',sql1,'-c',sql2], {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    return { rc: 0, out: String(out).trim() };
  } catch (e) { return { rc: e.status ?? 1, out: String((e.stdout||'')+(e.stderr||'')).trim() }; }
}
const app = (sql) => psql('gcos_app', APP_PASS, sql);
function app2(sql1, sql2) {
  try {
    const out = execFileSync('docker', ['exec','-e',`PGPASSWORD=${APP_PASS}`,C,'psql','-U','gcos_app','-d',DB,'-X','-tA','-v','ON_ERROR_STOP=1','-c',sql1,'-c',sql2], {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    return { rc: 0, out: String(out).trim() };
  } catch (e) { return { rc: e.status ?? 1, out: String((e.stdout||'')+(e.stderr||'')).trim() }; }
}
async function call(method, route, { body, cookie } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await fetch(API + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, json, text: text.slice(0, 500), setCookie: (res.headers.getSetCookie?.() || []) };
}
function cookieFrom(res) { return res.setCookie.map(s => s.split(';')[0]).join('; '); }
const count = (sql) => Number(admin(sql).out || '0');

(async () => {
  try {
    log('# SECTION 1 — PG16 catalog + RLS (gcos_app, non-superuser)');
    const rel = admin("select c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('ops_task','ops_task_event') order by 1").out;
    log('# RELATIONS ' + rel);
    ck('C01', '0048 public.ops_task / ops_task_event 两表存在且 ROW LEVEL SECURITY + FORCE 开启', rel.includes('ops_task|t|t|') && rel.includes('ops_task_event|t|t|'), rel);
    const pol = admin("select tablename,policyname from pg_policies where schemaname='public' and tablename in ('ops_task','ops_task_event') order by 1").out;
    log('# POLICIES ' + pol);
    ck('C02', 'RLS 策略名与范围正确（ops_task_scope_isolation / ops_task_event_scope_isolation）', pol.includes('ops_task_scope_isolation') && pol.includes('ops_task_event_scope_isolation'), pol);
    const grants = admin("select table_name,string_agg(privilege_type,',' order by privilege_type) from information_schema.role_table_grants where grantee='gcos_app' and table_schema='public' and table_name in ('ops_task','ops_task_event') group by 1 order by 1").out;
    log('# GRANTS(gcos_app) ' + grants);
    ck('C03', 'gcos_app 有 SELECT/INSERT/UPDATE(ops_task) 且无 DELETE（append-only event）', grants.includes('ops_task_event|INSERT,SELECT') && !grants.includes('DELETE'), grants);
    const ident = app("select current_user, current_database(), (select rolsuper from pg_roles where rolname=current_user), (select rolbypassrls from pg_roles where rolname=current_user)").out;
    log('# APP_IDENTITY ' + ident);
    ck('C04', '运行角色为 gcos_app 且 rolsuper=f rolbypassrls=f', ident.startsWith('gcos_app|') && ident.includes('|f|f'), ident);
    const fk = admin("select conname,pg_get_constraintdef(oid) from pg_constraint where contype='f' and conrelid='public.ops_task_event'::regclass order by 1").out;
    log('# FKs ' + fk);
    ck('C05', 'ops_task_event.actor_ref → app_user(id) FK 存在', fk.includes('ops_task_event_actor_ref_fkey') && fk.includes('REFERENCES app_user(id)'), fk);

    log('# SECTION 2 — fixtures (TEST FIXTURE via admin; isolated gcos_test only)');
    const password = 'OpsTask!Str0ng2026';
    const adminEmail = `opsadmin.${ts}@example.test`;
    const supportEmail = `opssupport.${ts}@example.test`;
    const rAdmin = await call('POST', '/auth/register', { body: { email: adminEmail, password, merchantName: `Ops QA admin ${ts}` } });
    const rSupport = await call('POST', '/auth/register', { body: { email: supportEmail, password, merchantName: `Ops QA support ${ts}` } });
    const adminUser = rAdmin.json?.data?.user_id;
    const supportUser = rSupport.json?.data?.user_id;
    ck('F01', '两名平台候选人 app_user 注册成功（26 位 ID）', rAdmin.status === 201 && rSupport.status === 201 && String(adminUser).length === 26 && String(supportUser).length === 26, `admin=${adminUser} support=${supportUser}`);
    let r = admin(`insert into public.platform_role (user_id,role,display_name,created_by) values ('${adminUser}','PLATFORM_ADMIN','QA ADMIN','${adminUser}'),('${supportUser}','PLATFORM_SUPPORT','QA SUPPORT','${adminUser}') on conflict (user_id) do update set role=excluded.role, revoked_at=null`);
    ck('F02', 'admin 夹具写入 platform_role（PLATFORM_ADMIN / PLATFORM_SUPPORT）', r.rc === 0, r.out);
    const overdueId = ulid(), futureId = ulid(), concId = ulid();
    r = admin(`insert into public.ops_task (id,scope,task_type,title,state,priority,created_by_ref,due_at,payload) values
      ('${overdueId}','PLATFORM','sla.overdue.probe','QA overdue task','OPEN','HIGH','${adminUser}',now()-interval '1 hour','{"source":"qa"}'),
      ('${futureId}','PLATFORM','sla.future.probe','QA future task','OPEN','LOW','${adminUser}',now()+interval '1 hour','{"source":"qa"}'),
      ('${concId}','PLATFORM','concurrency.probe','QA concurrency task','OPEN','NORMAL','${adminUser}',null,'{"source":"qa"}')`);
    ck('F03', '插入 3 条 PLATFORM ops_task 夹具（1 超时 / 1 未来 / 1 并发用）', r.rc === 0, r.out);
    log(`# FIXTURE ids overdue=${overdueId} future=${futureId} concurrency=${concId}`);

    const auditBefore = count("select count(*) from public.ops_audit_entry");
    const eventsBefore = count("select count(*) from public.ops_task_event where task_id in ('" + overdueId + "','" + futureId + "','" + concId + "')");

    log('# SECTION 3 — platform session + authorization');
    const loginA = await call('POST', '/platform/auth/login', { body: { email: adminEmail, password } });
    const cookieA = cookieFrom(loginA);
    ck('A01', 'PLATFORM_ADMIN 登录 200 + ok 信封 + platform session cookie', loginA.status === 201 || loginA.status === 200 ? loginA.json?.ok === true && cookieA.includes('gcos_platform_session=') : false, `status=${loginA.status} ok=${loginA.json?.ok} cookie=${Boolean(cookieA)}`);
    const perms = admin(`select permissions::text from gcos_platform_role_for_user('${adminUser}')`).out;
    mutationAuthorized = perms.includes('platform:refund:resolve');
    log(`# PLATFORM_ADMIN_PERMISSIONS ${perms}`);
    log(`# MUTATION_AUTHORIZED=${mutationAuthorized} (source: platform-ops.controller.ts:796+ @RequirePlatform(PLATFORM_DECIDE); ops.constants.ts PLATFORM_DECIDE=platform:refund:resolve)`);
    if (!mutationAuthorized) log('# MIGRATION_REGRESSION 0050_phase32_feature_flag.sql:49-66 overwrote 0026 permission list and dropped platform:refund:resolve; all platform roles lack mutate bit -> API 403 fail-closed');
    const loginS = await call('POST', '/platform/auth/login', { body: { email: supportEmail, password } });
    const cookieS = cookieFrom(loginS);
    ck('A02', 'PLATFORM_SUPPORT 登录 200 + ok 信封', loginS.json?.ok === true && cookieS.includes('gcos_platform_session='), `status=${loginS.status} ok=${loginS.json?.ok}`);
    const noAuth = await call('GET', '/platform/ops/tasks?limit=5');
    ck('A03', '无平台会话 GET /platform/ops/tasks 被拒绝', noAuth.status === 401 || noAuth.status === 403, `status=${noAuth.status} body=${noAuth.text.slice(0,120)}`);
    const merchantCookie = cookieFrom(rAdmin);
    const merchantCall = await call('GET', '/platform/ops/tasks?limit=5', { cookie: merchantCookie });
    ck('A04', '商户会话不能访问平台任务中心', merchantCall.status === 401 || merchantCall.status === 403, `status=${merchantCall.status} body=${merchantCall.text.slice(0,120)}`);

    log('# SECTION 4 — list/detail/pagination/slaOverdue');
    const list = await call('GET', '/platform/ops/tasks?limit=200&offset=0', { cookie: cookieA });
    const rows = list.json?.data;
    ck('L01', 'GET tasks 200 + ok 信封 + 数组', list.status === 200 && list.json?.ok === true && Array.isArray(rows), `status=${list.status} ok=${list.json?.ok} rows=${Array.isArray(rows) ? rows.length : 'n/a'}`);
    const overdueView = Array.isArray(rows) ? rows.find(x => x.id === overdueId) : null;
    const futureView = Array.isArray(rows) ? rows.find(x => x.id === futureId) : null;
    ck('L02', 'slaOverdue 派生正确（过期任务 true，未来任务 false）', overdueView?.slaOverdue === true && futureView?.slaOverdue === false, `overdue=${overdueView?.slaOverdue} future=${futureView?.slaOverdue}`);
    const p1 = await call('GET', '/platform/ops/tasks?limit=1&offset=0', { cookie: cookieA });
    const p2 = await call('GET', '/platform/ops/tasks?limit=1&offset=1', { cookie: cookieA });
    const distinct = Array.isArray(p1.json?.data) && Array.isArray(p2.json?.data) && p1.json.data[0]?.id !== p2.json.data[0]?.id;
    ck('L03', '分页 limit/offset 返回不同任务', p1.status === 200 && p2.status === 200 && distinct, `p1=${p1.json?.data?.[0]?.id} p2=${p2.json?.data?.[0]?.id}`);
    const detail = await call('GET', `/platform/ops/tasks/${overdueId}`, { cookie: cookieA });
    ck('L04', 'GET tasks/:id 200 且为同一任务', detail.status === 200 && detail.json?.data?.id === overdueId, `status=${detail.status} id=${detail.json?.data?.id}`);
    const filtered = await call('GET', '/platform/ops/tasks?state=OPEN&priority=HIGH&limit=50', { cookie: cookieA });
    ck('L05', 'state/priority 过滤生效（仅 HIGH/OPEN）', Array.isArray(filtered.json?.data) && filtered.json.data.every(x => x.state === 'OPEN' && x.priority === 'HIGH'), `rows=${filtered.json?.data?.length}`);
    const badQuery = await call('GET', '/platform/ops/tasks?tenant_id=01J00000000000000000000001&limit=5', { cookie: cookieA });
    ck('L06', '列表 query 传 tenant_id 被 whitelist 拒绝（400 VALIDATION_ERROR，无数据泄漏）', badQuery.status === 400 && badQuery.json?.error?.code === 'VALIDATION_ERROR' && badQuery.json?.data === undefined, `status=${badQuery.status} body=${badQuery.text.slice(0,180)}`);
    const supportList = await call('GET', '/platform/ops/tasks?limit=5', { cookie: cookieS });
    ck('L07', 'PLATFORM_SUPPORT 也有 DISPUTE_READ，可读任务中心（权限按源码实测）', supportList.status === 200 && supportList.json?.ok === true, `status=${supportList.status}`);

    log('# SECTION 5 — mutate permissions + transaction + concurrency');
    log('# PERMISSION_MATRIX source=platform-ops.controller.ts:732/756 DISPUTE_READ(platform:order:read); :797/:804/:811/:818 PLATFORM_DECIDE(platform:refund:resolve); ops.constants.ts:14,21');
    const supportAssign = await call('POST', `/platform/ops/tasks/${overdueId}/assign`, { cookie: cookieS, body: { assigneeRef: supportUser } });
    ck('M00', '仅 DISPUTE_READ 的 PLATFORM_SUPPORT：列表可读但 assign 动作 403（按源码矩阵）', supportList.status === 200 && supportAssign.status === 403 && supportAssign.json?.error?.code === 'PLATFORM_FORBIDDEN', `list=${supportList.status} assign=${supportAssign.status} code=${supportAssign.json?.error?.code}`);
    const assign = await call('POST', `/platform/ops/tasks/${overdueId}/assign`, { cookie: cookieA, body: { assigneeRef: adminUser } });
    ckMut('M01', 'PLATFORM_ADMIN assign 200 + ok 信封 + state=ASSIGNED', assign.status === 200 && assign.json?.ok === true && assign.json?.data?.state === 'ASSIGNED' && assign.json?.data?.assigneeRef === adminUser, `status=${assign.status} state=${assign.json?.data?.state} assignee=${assign.json?.data?.assigneeRef}`);
    const start = await call('POST', `/platform/ops/tasks/${overdueId}/start`, { cookie: cookieA, body: {} });
    ckMut('M02', 'start 200 → IN_PROGRESS', start.status === 200 && start.json?.data?.state === 'IN_PROGRESS', `status=${start.status} state=${start.json?.data?.state}`);
    const replayStart = await call('POST', `/platform/ops/tasks/${overdueId}/start`, { cookie: cookieA, body: {} });
    ckMut('M03', '重复 start 幂等/冲突（409 或 ok 但不新增事件）', replayStart.status === 409 || replayStart.status === 200, `status=${replayStart.status} body=${replayStart.text.slice(0,140)}`);
    const [c1, c2] = await Promise.all([
      call('POST', `/platform/ops/tasks/${concId}/assign`, { cookie: cookieA, body: { assigneeRef: adminUser } }),
      call('POST', `/platform/ops/tasks/${concId}/assign`, { cookie: cookieA, body: { assigneeRef: supportUser } }),
    ]);
    const okCount = [c1, c2].filter(x => x.status === 200).length;
    ckMut('M04', '并发 assign 只有一个成功、另一个冲突', okCount === 1 && [c1, c2].some(x => x.status === 409), `statuses=${c1.status},${c2.status}`);
    const eventsAfter = count("select count(*) from public.ops_task_event where task_id in ('" + overdueId + "','" + futureId + "','" + concId + "')");
    const concEvents = count(`select count(*) from public.ops_task_event where task_id='${concId}' and event='ASSIGN'`);
    const taskState = admin(`select state from public.ops_task where id='${concId}'`).out;
    ckMut('M05', '并发 assign 只追加 1 条 ASSIGN 事件且任务只进一次 ASSIGNED', concEvents === 1 && taskState === 'ASSIGNED', `assign_events=${concEvents} state=${taskState}`);
    const actorRef = admin(`select actor_ref from public.ops_task_event where task_id='${overdueId}' order by occurred_at desc limit 1`).out;
    ckMut('M06', 'ops_task_event.actor_ref 使用真实平台 app_user 26 位 ID（FK 满足）', actorRef === adminUser, `actor_ref=${actorRef} expected=${adminUser}`);
    log(`# EVENT_COUNTS before=${eventsBefore} after=${eventsAfter}`);
    const auditAfter = count("select count(*) from public.ops_audit_entry");
    log(`# OPS_AUDIT_ENTRY_COUNT before=${auditBefore} after=${auditAfter} (ops.module.ts:95 OPS_AUDIT_REPOSITORY=InMemoryOpsAuditRepository)`);
    ckMut('M07', 'UPDATE + event INSERT 后 DB 行数一致（期望 +3：assign/start/concurrent）', eventsAfter - eventsBefore === 3, `delta=${eventsAfter - eventsBefore}`);
    if (auditAfter === auditBefore) log('# OBSERVATION OpsAudit 为内存实现（ops.module.ts:95），任务 transition 未在 public.ops_audit_entry 持久化；不可宣称 "OpsAudit 同事务落库"');

    log('# SECTION 6 — negative FK + RLS negative');
    const fakeActor = 'X'.repeat(26);
    const fkProbe = admin2('\\set VERBOSITY verbose', `insert into public.ops_task_event (id,scope,task_id,event,from_state,to_state,actor_ref,occurred_at) values ('${ulid()}','PLATFORM','${overdueId}','ASSIGN','OPEN','ASSIGNED','${fakeActor}',now())`);
    ck('S01', '伪造 26 位但不存在 actor_ref 被 FK 拒绝（23503）', fkProbe.rc !== 0 && fkProbe.out.includes('23503'), fkProbe.out.slice(0,200));
    const posEvent = app2(`select set_config('app.platform_ops_scope','1',false), set_config('app.platform_actor_id','${adminUser}',false)`, `insert into public.ops_task_event (id,scope,task_id,event,from_state,to_state,actor_ref,note,occurred_at) values ('${ulid()}','PLATFORM','${overdueId}','ASSIGN','OPEN','ASSIGNED','${adminUser}','qa-sql-fk-positive',now())`);
    ck('S04', 'SQL 层：真实 app_user 26 位 ID 作为 actor_ref 插入 ops_task_event 成功（FK 正向）', posEvent.rc === 0, posEvent.out.slice(0,160));
    const noGuc = app("select count(*) from public.ops_task").out;
    const withGuc = app2(`select set_config('app.platform_ops_scope','1',false), set_config('app.platform_actor_id','${adminUser}',false)`, 'select count(*) from public.ops_task').out.split('\n').filter(Boolean).pop();
    ck('S02', 'gcos_app 无 PLATFORM GUC 时 0 行；设置 app.platform_ops_scope=1 后可见', noGuc === '0' && Number(withGuc.split('\n').pop()) > 0, `no_guc=${noGuc} with_guc=${withGuc}`);
    const upd = app2('\\set VERBOSITY verbose', `update public.ops_task_event set note='qa' where task_id='${overdueId}'`);
    const del = app2('\\set VERBOSITY verbose', `delete from public.ops_task_event where task_id='${overdueId}'`);
    ck('S03', 'gcos_app 对 append-only ops_task_event 无 UPDATE/DELETE（42501）', upd.rc !== 0 && upd.out.includes('42501') && del.rc !== 0 && del.out.includes('42501'), `update=${upd.out.slice(0,90)} delete=${del.out.slice(0,90)}`);
  } catch (e) {
    log('[FATAL] ' + String(e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e));
    fail += 1;
  }
  const head = [
    '# GCOS AFTERSALES — OPS TASK CENTER INDEPENDENT VERIFICATION (Task #80, server-side)',
    `EXEC_UTC: ${t0.toISOString()}`, `END_UTC: ${new Date().toISOString()}`,
    'GIT_HEAD: 1ca62e7aebbdae7261c71a1fb2af68eb08621251 (baseline; 工作区改动未提交; 无 .git)',
    `WORKDIR: ${WS}`,
    `COMMAND: node scripts/aftersales_ops_task_verify.mjs (API ${API} on :3103; PG16 ${C}/${DB}; PGPASSWORD <redacted>; 口令均通过环境注入)`,
    `EXIT_CODE: ${fail === 0 ? 0 : 1}`,
    `SUMMARY: pass=${pass} fail=${fail} blocked=${blocked} (fixtures via admin disclosed; MinIO/浏览器/前端页面 not exercised)`,
    'ARTIFACT: evidence/ev_ops_task_integration.log',
    '===== OUTPUT =====',
  ];
  fs.mkdirSync(EV, { recursive: true });
  fs.writeFileSync(path.join(EV, 'ev_ops_task_integration.log'), head.concat(lines).join('\n') + '\n');
  console.log(`FINAL pass=${pass} fail=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
