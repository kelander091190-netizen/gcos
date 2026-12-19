import { describe, it, expect, vi, afterEach } from 'vitest';
import { getProfile, updateProfile, listCustomers, isOk } from './auth-api';

/** Verify the merchant profile client sends only authorized fields to the
 * correct paths, and NEVER leaks a client-supplied tenant_id (MVP-04.2A-B4). */
describe('merchant profile API client (no business rules)', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch(payload: unknown) {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => payload,
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('GET /merchant/profile with credentials', async () => {
    const f = stubFetch({
      ok: true,
      data: {
        tenant_id: 'T',
        display_name: '名',
        contact_email: null,
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      request_id: 'r',
    });
    const res = await getProfile();
    expect(isOk(res)).toBe(true);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/v1/merchant/profile');
    expect(init.credentials).toBe('include');
    expect(init.method).toBeUndefined(); // GET by default
  });

  it('PATCH /merchant/profile sends only displayName + contactEmail', async () => {
    const f = stubFetch({
      ok: true,
      data: {
        tenant_id: 'T',
        display_name: '新名',
        contact_email: 'b@x.com',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      request_id: 'r',
    });
    const res = await updateProfile({ displayName: '新名', contactEmail: 'b@x.com' });
    expect(isOk(res)).toBe(true);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/v1/merchant/profile');
    expect(init.method).toBe('PATCH');
    const body = JSON.parse(init.body);
    expect(Object.keys(body).sort()).toEqual(['contactEmail', 'displayName']);
    expect(body).not.toHaveProperty('tenant_id');
    expect(body).not.toHaveProperty('tenantId');
  });

  it('GET /merchant/customers sends no tenant/query filter', async () => {
    const f = stubFetch({
      ok: true,
      data: [],
      request_id: 'r',
    });
    const res = await listCustomers();
    expect(isOk(res)).toBe(true);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/v1/merchant/customers');
    expect(init.credentials).toBe('include');
    expect(init.body).toBeUndefined();
  });

  it('surfaces API error envelopes for the UI to render', async () => {
    stubFetch({
      error: { code: 'TENANT_ACCESS_DENIED', message: '无权', request_id: 'r', retryable: false },
    });
    const res = await updateProfile({ displayName: 'x' });
    expect(isOk(res)).toBe(false);
  });
});
