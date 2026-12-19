/**
 * SEC-003 - outbound network / SSRF boundary.
 *
 * Pure, dependency-free validation for any URL the API may fetch. It never
 * performs a request itself; callers must pass the validated URL to their HTTP
 * client. Strict mode (an explicit host allowlist) is the recommended
 * production posture because DNS resolution can be rebound after validation.
 */

export interface NetworkGuardOptions {
  /** Plain HTTP is denied by default. */
  readonly allowHttp?: boolean;
  /** Allowed TCP ports. Defaults to 443 (https) or 80 (http when allowed). */
  readonly allowedPorts?: readonly number[];
  /** Exact, lower-cased hostnames permitted. When set, this is the only path. */
  readonly allowedHosts?: readonly string[];
  /** Explicit denylist applied even when no allowlist is configured. */
  readonly blockedHosts?: readonly string[];
  readonly maxLength?: number;
}

export class NetworkGuardError extends Error {
  constructor(code: string) {
    super(code);
    this.name = 'NetworkGuardError';
  }
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return true;
  const a = Number(parts[0]);
  const b = Number(parts[1]);
  const c = Number(parts[2]);
  if ([a, b, c, Number(parts[3])].some((n) => n > 255)) return true;
  return (
    a === 0 ||                                    // 0.0.0.0/8
    a === 10 ||                                   // 10/8
    a === 127 ||                                  // loopback
    (a === 169 && b === 254) ||                   // link-local
    (a === 172 && b >= 16 && b <= 31) ||          // private
    (a === 192 && b === 168) ||                   // private
    (a === 100 && b >= 64 && b <= 127) ||         // CGNAT
    (a === 198 && (b === 18 || b === 19)) ||      // benchmarking
    (a === 192 && b === 0) ||                     // IETF protocol assignments
    (a === 198 && b === 51) ||                    // documentation
    (a === 203 && b === 0 && c === 113) ||        // documentation
    a >= 224                                      // multicast + reserved
  );
}

function isBlockedHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.home.arpa')) return true;
  if (/^\[?::/.test(h)) return true; // IPv6 literals (incl. ::ffff mapped) are not allowed.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return isBlockedIpv4(h);
  if (h === 'metadata.google.internal' || h === '169.254.169.254') return true;
  return false;
}

/** Validate and normalize an external URL. Throws NetworkGuardError on any violation. */
export function assertSafeExternalUrl(raw: unknown, options: NetworkGuardOptions = {}): URL {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new NetworkGuardError('NETWORK_URL_REQUIRED');
  }
  const input = raw.trim();
  const max = options.maxLength ?? 2048;
  if (input.length > max) throw new NetworkGuardError('NETWORK_URL_TOO_LONG');

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new NetworkGuardError('NETWORK_URL_MALFORMED');
  }

  const scheme = url.protocol.toLowerCase();
  const allowHttp = options.allowHttp === true;
  if (scheme !== 'https:' && !(allowHttp && scheme === 'http:')) {
    throw new NetworkGuardError('NETWORK_SCHEME_FORBIDDEN');
  }
  if (url.username || url.password) throw new NetworkGuardError('NETWORK_CREDENTIALS_FORBIDDEN');

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host.length === 0) throw new NetworkGuardError('NETWORK_HOST_REQUIRED');

  const allow = options.allowedHosts?.map((h) => h.toLowerCase().replace(/\.$/, ''));
  const deny = (options.blockedHosts ?? []).map((h) => h.toLowerCase().replace(/\.$/, ''));
  if (allow && allow.length > 0) {
    if (!allow.includes(host)) throw new NetworkGuardError('NETWORK_HOST_NOT_ALLOWLISTED');
  } else if (deny.includes(host) || isBlockedHostname(host)) {
    throw new NetworkGuardError('NETWORK_HOST_FORBIDDEN');
  }

  const defaultPort = scheme === 'https:' ? 443 : 80;
  const port = url.port ? Number(url.port) : defaultPort;
  const ports = options.allowedPorts ?? [defaultPort];
  if (!Number.isInteger(port) || !ports.includes(port)) {
    throw new NetworkGuardError('NETWORK_PORT_FORBIDDEN');
  }

  return url;
}

/** Convenience strict validator for a known set of integration hosts. */
export function createAllowlistedUrlValidator(allowedHosts: readonly string[]): (raw: unknown) => URL {
  return (raw) => assertSafeExternalUrl(raw, { allowedHosts, allowedPorts: [443] });
}
