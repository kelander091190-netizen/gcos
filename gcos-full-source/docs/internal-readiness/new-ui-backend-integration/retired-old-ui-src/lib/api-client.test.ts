import { describe, it, expect, vi } from 'vitest';
import { ApiClient } from './api-client';

describe('ApiClient (frontend, no business rules)', () => {
  it('calls only the configured API base and returns health body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, status: 'live' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new ApiClient('http://localhost:3001/api/v1');
    const result = await client.health();

    expect(result).toEqual({ ok: true, status: 'live' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/api/v1/health/live',
      expect.objectContaining({ headers: expect.any(Object) }),
    );
    vi.unstubAllGlobals();
  });
});
