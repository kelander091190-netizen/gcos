import { headers } from 'next/headers';
import { env } from '../env';
import type { PublicWebsite } from './public-website-api';

/**
 * Server-only public website read. The NEXT.js server calls the SAME NestJS
 * public read endpoint as the browser: tenant is resolved server-side from
 * public_website_index, only the current published release is read, and draft
 * state is never returned. No direct DB access and no static/mock data here.
 */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function apiRoot(): string {
  const configured = (process.env.API_UPSTREAM ?? env.apiBaseUrl).replace(/\/+$/, '');
  return configured.endsWith('/api/v1') ? configured : `${configured}/api/v1`;
}

export async function fetchPublishedWebsite(slug: string): Promise<PublicWebsite | null> {
  if (typeof slug !== 'string' || slug.length < 3 || slug.length > 40 || !SLUG_RE.test(slug)) {
    return null;
  }
  try {
    const res = await fetch(`${apiRoot()}/public/websites/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { ok?: boolean; data?: PublicWebsite };
    if (!body.ok || !body.data || !Array.isArray(body.data.pages)) return null;
    return body.data;
  } catch {
    // Fail closed: any upstream/network failure is indistinguishable from
    // "not published". Never leak API errors or internal ids to visitors.
    return null;
  }
}

/** Absolute origin for server-rendered OG image / favicon / canonical URLs. */
export async function getRequestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto =
    h.get('x-forwarded-proto') ??
    (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${proto}://${host}`;
}
