'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BuyerShell } from '../../../components/buyer-shell';
import { OpsBuyerGate } from '../../../components/ops-buyer-gate';
import { AsyncError } from '../../../components/async-state';
import { Card } from '../../../components/merchant-ui';
import { buyerOpsApi, type TicketView } from '../../../lib/ops-api';

function NewTicketForm({ csrfToken }: { csrfToken: string }) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<TicketView | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(): Promise<void> {
    if (subject.trim().length < 2 || body.trim().length < 3) {
      setError('请填写主题和至少 3 个字符的问题描述');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setCreated(await buyerOpsApi.createTicket(csrfToken, subject.trim(), body.trim()));
      setSubject('');
      setBody('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '工单提交失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <BuyerShell subtitle="客服工单 · 内部模拟">
      <h1>新建客服工单</h1>
      <p className="ui-subtitle">
        INTERNAL_SIMULATION / LOCAL_ONLY · 回复只产生内部通知意图，不外发邮件/短信
      </p>
      {error && <AsyncError message={error} />}
      {created && (
        <p className="alert alert-success" role="status">
          工单已创建：<code>{created.id}</code>（{created.status}）{' '}
          <Link href="/support/tickets">查看我的工单</Link>
        </p>
      )}
      <Card title="工单内容">
        <label className="field">
          主题
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="简要描述问题"
          />
        </label>
        <label className="field" style={{ marginTop: 12 }}>
          问题描述
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            placeholder="请提供订单号、现象与期望结果"
          />
        </label>
        <div style={{ marginTop: 12 }}>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? '提交中…' : '提交工单'}
          </button>
        </div>
      </Card>
    </BuyerShell>
  );
}

export default function BuyerSupportNewPage() {
  return <OpsBuyerGate>{(csrfToken) => <NewTicketForm csrfToken={csrfToken} />}</OpsBuyerGate>;
}
