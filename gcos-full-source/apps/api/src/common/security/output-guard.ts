/**
 * SEC-003 - output encoding / redaction boundary.
 *
 * Helpers for safe rendering and for keeping secrets out of logs and error
 * responses. They do not replace framework auto-escaping; they are explicit
 * helpers for the few paths that build strings by hand.
 */

import { stripDangerousKeys } from './input-guard';

/** Escape all characters that can break out of an HTML text/attribute context. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#47;');
}

const BEARER_RE = /(\bBearer\s+)[A-Za-z0-9._~+/-]{8,}=*/gi;
const TOKEN_RE = /(token|secret|password|authorization|api[_-]?key)\s*[:=]\s*[^\s,;"']{6,}/gi;

/** Best-effort redaction for free-form text before it is logged. */
export function redactSecrets(value: string): string {
  return value
    .replace(BEARER_RE, '$1[REDACTED]')
    .replace(TOKEN_RE, (m) => {
      const eq = m.search(/[:=]/);
      return `${m.slice(0, eq + 1)} [REDACTED]`;
    });
}

/** JSON.stringify after removing prototype-pollution carriers. */
export function safeJsonStringify(value: unknown): string {
  return JSON.stringify(stripDangerousKeys(value));
}

/** Truncate untrusted text included in an error message (bounded output). */
export function boundOutput(value: string, max = 500): string {
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}
