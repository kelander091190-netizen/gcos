import { err, ErrorEnvelope, ErrorCode } from '@gcos/shared';
import { env } from '../env';

/**
 * Thin API client. Calls the single NestJS business API only.
 * Frontend MUST NOT implement business rules or access the DB directly.
 */
export class ApiClient {
  constructor(private readonly baseUrl: string = env.apiBaseUrl) {}

  async request<T>(path: string, init?: RequestInit): Promise<T | ErrorEnvelope> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    try {
      const res = await fetch(url, {
        ...init,
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      });
      const body = (await res.json()) as T;
      if (!res.ok) return body as unknown as ErrorEnvelope;
      return body;
    } catch (error) {
      return err('INTERNAL_ERROR' as ErrorCode, `API unreachable: ${String(error)}`, 'client');
    }
  }

  health(): Promise<unknown> {
    return this.request('/health/live');
  }
}

export const apiClient = new ApiClient();
