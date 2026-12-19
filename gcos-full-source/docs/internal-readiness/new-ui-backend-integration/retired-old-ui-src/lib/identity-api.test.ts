import { describe, expect, it, vi } from 'vitest';
import { identityApi, identityResult, INTERNAL_SIMULATION_NOTICE } from './identity-api';
import { OpsApiError } from './ops-api';

function mockFetch(body: unknown, status = 200) {
  const fn = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('identity-api client', () => {
  it('calls the KYB history API without sending tenant or role', async () => {
    const fetchMock = mockFetch({ ok: true, data: [], request_id: 'r1' });
    expect(await identityApi.merchant.kybHistory()).toEqual([]);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/merchant/kyb/history');
    expect(fetchMock.mock.calls[0][1]?.body).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('exposes supplement, resubmit and binding routes', async () => {
    const fetchMock = mockFetch({ ok: true, data: { status: 'ACTIVE' }, request_id: 'r2' });
    await identityApi.merchant.supplementKyb({
      legalName: 'A',
      countryCode: 'CN',
      registeredAddress: 'X',
      note: '补充',
    });
    await identityApi.merchant.resubmitKyb({
      legalName: 'A',
      countryCode: 'CN',
      registeredAddress: 'X',
      note: '重交',
    });
    await identityApi.merchant.binding();
    const urls = fetchMock.mock.calls.map((call) => call[0]);
    expect(urls).toEqual([
      '/api/v1/merchant/kyb/supplement',
      '/api/v1/merchant/kyb/resubmit',
      '/api/v1/merchant/identity/binding',
    ]);
    vi.unstubAllGlobals();
  });

  it('sends step-up password only in the platform decision body', async () => {
    const fetchMock = mockFetch({ ok: true, data: { id: 'case-1' }, request_id: 'r3' });
    await identityApi.platform.decide('case-1', {
      outcome: 'NEEDS_INFO',
      reasonCode: '补充',
      confirmPassword: 'pw',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/platform/identity/cases/case-1/decision');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      outcome: 'NEEDS_INFO',
      reasonCode: '补充',
      confirmPassword: 'pw',
    });
    vi.unstubAllGlobals();
  });

  it('returns a retryable result object on transport failure', async () => {
    mockFetch(
      {
        error: {
          code: 'PLATFORM_FORBIDDEN',
          message: '无权限',
          request_id: 'r4',
          retryable: false,
        },
      },
      403,
    );
    const result = await identityResult.platform.cases();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(OpsApiError);
      expect(result.error.code).toBe('PLATFORM_FORBIDDEN');
    }
    expect(INTERNAL_SIMULATION_NOTICE).toContain('非真实第三方核验');
    vi.unstubAllGlobals();
  });
});
