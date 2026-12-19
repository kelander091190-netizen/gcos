import { describe, it, expect } from 'vitest';
import type { ApiResult, FileView, ProductView } from './auth-api';
import { isOk } from './auth-api';
import {
  scanState,
  isFailedOrSkipped,
  isDownloadCandidate,
  isRescanAllowed,
  formatBytes,
  formatTime,
  purposeLabel,
  placeholder,
  isArchived,
  findLinkedProducts,
  assocState,
  linkedCount,
  createSingleFlight,
  isTerminal,
  runRescanFlow,
  type AssocState,
} from './file-management';

const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data, request_id: 'r' });
const fail = (code: string): ApiResult<never> => ({
  error: { code, message: `error:${code}`, request_id: 'r', retryable: false },
});

function file(overrides: Partial<FileView> = {}): FileView {
  return {
    id: 'F1',
    tenant_id: 'T1',
    object_key: 'tenants/T1/incoming/x',
    purpose: 'digital_delivery',
    filename: '课程资料.zip',
    content_type: 'application/zip',
    size_bytes: 2048,
    sha256: 'abc',
    status: 'available',
    scan_status: 'clean',
    upload_attempt: 1,
    incoming_version_id: 'v1',
    final_object_key: 'tenants/T1/final/F1',
    final_version_id: 'v2',
    final_sha256: 'def',
    final_size_bytes: 2048,
    scan_engine_version: 'clamav-1.4',
    scan_signature_version: 'sig',
    scan_result_detail: 'OK',
    scanned_at: '2026-01-01T00:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function product(overrides: Partial<ProductView> = {}): ProductView {
  return {
    id: 'P1',
    tenant_id: 'T1',
    store_id: 'S1',
    name: '商品A',
    description: null,
    cover_file_id: null,
    digital_file_id: null,
    category: null,
    amount_minor: 100,
    pricing_currency: 'CNY',
    type: 'digital',
    status: 'active',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    archived_at: null,
    ...overrides,
  };
}

describe('双维度状态展示 (3/9/10/11)', () => {
  it('3. available+clean -> 可下载候选，安全 tone', () => {
    const s = scanState('available', 'clean');
    expect(s.kind).toBe('downloadable');
    expect(s.downloadCandidate).toBe(true);
    expect(s.tone).toBe('ok');
    expect(isDownloadCandidate(file())).toBe(true);
  });

  it('9. quarantined+error -> 不可下载，异常 tone', () => {
    const s = scanState('quarantined', 'error');
    expect(s.kind).toBe('error');
    expect(s.downloadCandidate).toBe(false);
    expect(isDownloadCandidate(file({ status: 'quarantined', scan_status: 'error' }))).toBe(false);
  });

  it('10. blocked+infected -> 不可下载', () => {
    const s = scanState('blocked', 'infected');
    expect(s.kind).toBe('blocked');
    expect(s.downloadCandidate).toBe(false);
    expect(isDownloadCandidate(file({ status: 'blocked', scan_status: 'infected' }))).toBe(false);
  });

  it('11. failed / skipped 不得显示为 clean', () => {
    expect(isFailedOrSkipped(file({ status: 'failed' }))).toBe(true);
    expect(isFailedOrSkipped(file({ scan_status: 'skipped' }))).toBe(true);
    expect(scanState('failed', 'clean').downloadCandidate).toBe(false);
    expect(scanState('available', 'skipped').downloadCandidate).toBe(false);
    expect(scanState('failed', 'clean').tone).not.toBe('ok');
  });

  it('未知组合显示 unknown 且不允许下载', () => {
    const s = scanState('available', 'infected');
    expect(s.kind).toBe('unknown');
    expect(s.tone).toBe('unknown');
    expect(s.downloadCandidate).toBe(false);
    expect(s.label).toContain('未知');
  });

  it('缺少 final key/version 的 available+clean 也不是下载候选', () => {
    expect(isDownloadCandidate(file({ final_object_key: null }))).toBe(false);
    expect(isDownloadCandidate(file({ final_version_id: null }))).toBe(false);
  });

  it('未关联任何商品的 available+clean 文件不得显示为下载候选', () => {
    expect(isDownloadCandidate(file({ id: 'F1' }), [])).toBe(false);
    expect(
      isDownloadCandidate(file({ id: 'F1' }), [product({ id: 'P1', digital_file_id: 'F1' })]),
    ).toBe(true);
  });
});

describe('商品反查 (4/5/6/7 + 跨租户)', () => {
  it('4. 两个文件关联同一个商品 -> 各自都能反查到该商品', () => {
    const products = [product({ id: 'P1', digital_file_id: 'F1' })];
    expect(findLinkedProducts('F1', products).map((p) => p.id)).toEqual(['P1']);
    expect(findLinkedProducts('F2', products)).toEqual([]);
  });

  it('5. 一个文件关联多个商品 -> 全部展示', () => {
    const products = [
      product({ id: 'P1', digital_file_id: 'F1' }),
      product({ id: 'P2', cover_file_id: 'F1' }),
      product({ id: 'P3', digital_file_id: 'F1', cover_file_id: 'F1' }),
      product({ id: 'P4', digital_file_id: 'F2' }),
    ];
    expect(findLinkedProducts('F1', products).map((p) => p.id)).toEqual(['P1', 'P2', 'P3']);
  });

  it('6. 已归档商品标注归档', () => {
    const archived = product({
      id: 'P2',
      digital_file_id: 'F1',
      status: 'archived',
      archived_at: '2026-02-01T00:00:00.000Z',
    });
    expect(isArchived(archived)).toBe(true);
    expect(findLinkedProducts('F1', [archived])[0]).toMatchObject({
      archived: true,
      status: 'archived',
    });
  });

  it('7. 商品反查失败 -> unavailable，不得伪装为未关联', () => {
    const assoc = assocState(fail('PRODUCT_LIST_FAILED'));
    expect(assoc.state).toBe('unavailable');
    expect(linkedCount('F1', assoc)).toBeNull();
    expect(assocState(null).state).toBe('unavailable');
  });

  it('无关联商品 -> ready 且 count=0（可显示未关联商品）', () => {
    const assoc: AssocState = assocState(ok<ProductView[]>([]));
    expect(assoc.state).toBe('ready');
    expect(linkedCount('F1', assoc)).toBe(0);
  });

  it('18. 跨租户：产品列表只含本 API 返回的数据，反查不会引入外部商品', () => {
    // 前端不做 tenant 计算；仅对服务端返回的 ProductView[] 反查。
    const tenantProducts = [product({ id: 'P1', tenant_id: 'T1', digital_file_id: 'F1' })];
    expect(findLinkedProducts('F1', tenantProducts)).toHaveLength(1);
    expect(findLinkedProducts('F1', tenantProducts)[0].id).toBe('P1');
    expect(findLinkedProducts('F1', [])).toHaveLength(0);
  });
});

describe('rescan 门控与单飞 (12/13/14)', () => {
  it('12. rescan 只对 quarantined/blocked/failed 允许', () => {
    expect(isRescanAllowed(file({ status: 'quarantined' }))).toBe(true);
    expect(isRescanAllowed(file({ status: 'blocked' }))).toBe(true);
    expect(isRescanAllowed(file({ status: 'failed' }))).toBe(true);
    expect(isRescanAllowed(file({ status: 'pending' }))).toBe(false);
    expect(isRescanAllowed(file({ status: 'scanning' }))).toBe(false);
    expect(isRescanAllowed(file({ status: 'available' }))).toBe(false);
  });

  it('13. 在途第二次调用被跳过，wrapped 函数只执行一次', async () => {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const guard = createSingleFlight(async () => {
      calls++;
      await gate;
      return 'done';
    });
    const first = guard.run();
    expect(guard.isBusy()).toBe(true);
    const second = await guard.run();
    expect(second.skipped).toBe(true);
    expect(calls).toBe(1);
    release();
    expect((await first).value).toBe('done');
    expect(guard.isBusy()).toBe(false);
  });

  it('14. rescan 请求失败被如实返回（不静默吞掉）', async () => {
    const guard = createSingleFlight(async () => {
      const r: ApiResult<FileView> = fail('FILE_NOT_READY');
      if (!isOk(r)) throw new Error(r.error.message);
      return r;
    });
    const result = await guard.run();
    expect(result.error).toBeInstanceOf(Error);
    expect((result.error as Error).message).toContain('FILE_NOT_READY');
  });
});

describe('轮询 (15/16/17)', () => {
  const terminal = file({ status: 'available', scan_status: 'clean' });
  const mid = file({ status: 'quarantined', scan_status: 'pending' });

  it('终态判定', () => {
    expect(isTerminal(terminal)).toBe(true);
    expect(isTerminal(file({ status: 'blocked', scan_status: 'infected' }))).toBe(true);
    expect(isTerminal(file({ status: 'quarantined', scan_status: 'error' }))).toBe(true);
    expect(isTerminal(mid)).toBe(false);
  });

  it('15. 轮询正常终止：rescan 后再 GET 到终态', async () => {
    let n = 0;
    const res = await runRescanFlow('F1', {
      rescan: async () => ok(mid),
      getFile: async () => (++n === 1 ? ok(mid) : ok(terminal)),
      sleep: async () => {},
      now: () => 0,
    });
    expect(res.kind).toBe('done');
    if (res.kind === 'done') expect(res.file.status).toBe('available');
  });

  it('16. 轮询超时：始终非终态 -> timeout，不显示成功', async () => {
    let t = 0;
    const res = await runRescanFlow('F1', {
      rescan: async () => ok(mid),
      getFile: async () => ok(mid),
      sleep: async () => {
        t += 1000;
      },
      now: () => t,
      timeoutMs: 3000,
      intervalMs: 1000,
    });
    expect(res.kind).toBe('timeout');
    expect((res as { file: FileView | null }).file?.status).toBe('quarantined');
  });

  it('17. 组件关闭（cancelled）后停止轮询，且不重复 rescan', async () => {
    let rescanCalls = 0;
    let getCalls = 0;
    let cancelled = false;
    const res = await runRescanFlow('F1', {
      rescan: async () => {
        rescanCalls++;
        return ok(mid);
      },
      getFile: async () => {
        getCalls++;
        return ok(mid);
      },
      sleep: async () => {
        cancelled = true;
      },
      now: () => 0,
      isCancelled: () => cancelled,
    });
    expect(res.kind).toBe('cancelled');
    expect(rescanCalls).toBe(1);
    expect(getCalls).toBe(0);
  });

  it('rescan 初次请求即失败 -> error（实际错误上抛）', async () => {
    const res = await runRescanFlow('F1', {
      rescan: async () => fail('FILE_NOT_READY'),
      getFile: async () => ok(mid),
      sleep: async () => {},
      now: () => 0,
    });
    expect(res.kind).toBe('error');
    if (res.kind === 'error') expect(res.error.code).toBe('FILE_NOT_READY');
  });

  it('轮询中详情 GET 失败 -> error，不误报成功', async () => {
    const res = await runRescanFlow('F1', {
      rescan: async () => ok(mid),
      getFile: async () => fail('FILE_NOT_FOUND'),
      sleep: async () => {},
      now: () => 0,
    });
    expect(res.kind).toBe('error');
  });
});

describe('安全展示辅助', () => {
  it('final_object_key 仅以存在/不存在表示，不暴露路径', () => {
    expect(placeholder(file().final_object_key ? '存在' : '', '不存在')).toBe('存在');
    expect(
      placeholder(file({ final_object_key: null }).final_object_key ? '存在' : '', '不存在'),
    ).toBe('不存在');
  });

  it('scan_result_detail 仅作为纯文本占位，空值显示占位符', () => {
    expect(placeholder(null)).toBe('—');
    expect(placeholder('')).toBe('—');
    // 非空值原样返回（React 以文本节点渲染，不会当作 HTML 执行）
    expect(placeholder('<script>x</script>')).toBe('<script>x</script>');
  });

  it('formatBytes / formatTime / purposeLabel / placeholder', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(null)).toBe('—');
    expect(formatTime(null)).toBe('—');
    expect(purposeLabel('product_cover')).toBe('商品封面');
    expect(purposeLabel('digital_delivery')).toBe('数字交付');
    expect(placeholder(undefined, '未知')).toBe('未知');
  });

  it('列表正常/空/失败由 ApiResult 决定（纯 helper 不伪造数据）', () => {
    const list = [file(), file({ id: 'F2' })];
    expect(isOk(ok(list))).toBe(true);
    expect(isOk(ok<ProductView[]>([]))).toBe(true);
    expect(isOk(fail('AUTH_REQUIRED'))).toBe(false);
  });
});
