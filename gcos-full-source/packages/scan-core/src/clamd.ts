import net from 'node:net';

/**
 * Minimal ClamAV clamd client using the INSTREAM protocol over TCP.
 * No native/compiled antivirus dependency — just the documented clamd text protocol.
 * Reference: https://docs.clamav.net/manual/Usage/Scanning.html (clamd INSTREAM).
 *
 * Security notes:
 *  - Only the raw bytes are sent; results are parsed strictly.
 *  - Return codes are classified into a closed set: clean | infected | error.
 *  - Any protocol/connection/timeout anomaly maps to 'error' (fail-closed).
 */

export type ScanVerdict = 'clean' | 'infected' | 'error';

export interface ScanOutcome {
  verdict: ScanVerdict;
  raw: string;
  signature?: string;
}

export interface ClamVersion {
  raw: string;
  engine: string | null;
  signature: string | null;
}

const HOST = process.env.CLAMAV_HOST ?? '127.0.0.1';
const PORT = Number(process.env.CLAMAV_PORT ?? '3310');
const TIMEOUT_MS = Number(process.env.CLAMAV_TIMEOUT_MS ?? '30000');

function classify(raw: string): ScanOutcome {
  const line = raw.replace(/\x00/g, '').trim();
  if (/:\s*OK$/i.test(line)) return { verdict: 'clean', raw: line };
  const found = line.match(/:\s*(.+?)\s+FOUND$/i);
  if (found) return { verdict: 'infected', raw: line, signature: found[1] };
  return { verdict: 'error', raw: line || 'empty clamd response' };
}

/** Scan one in-memory buffer; resolves with a classified verdict. Never throws for scan results. */
export function scanBuffer(bytes: Buffer): Promise<ScanOutcome> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (outcome: ScanOutcome) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(outcome);
    };
    const timer = setTimeout(() => finish({ verdict: 'error', raw: 'clamd timeout' }), TIMEOUT_MS);
    timer.unref?.();

    socket.setTimeout(TIMEOUT_MS);
    socket.on('timeout', () => finish({ verdict: 'error', raw: 'clamd connection timeout' }));
    socket.on('error', (err) => finish({ verdict: 'error', raw: `clamd error: ${err.message}` }));
    socket.connect(PORT, HOST, () => {
      const response: Buffer[] = [];
      socket.on('data', (chunk) => {
        response.push(chunk);
        const all = Buffer.concat(response);
        if (all.includes(0) || all.includes(10)) {
          clearTimeout(timer);
          finish(classify(all.toString('utf8')));
        }
      });
      socket.write('zINSTREAM\0');
      for (let i = 0; i < bytes.length; i += 2048) {
        const chunk = bytes.subarray(i, i + 2048);
        const prefix = Buffer.alloc(4);
        prefix.writeUInt32BE(chunk.length, 0);
        socket.write(prefix);
        socket.write(chunk);
      }
      const end = Buffer.alloc(4);
      end.writeUInt32BE(0, 0);
      socket.write(end);
    });
  });
}

/** Read clamd version/signature info. Returns null fields on any failure (never throws). */
export function readVersion(): Promise<ClamVersion> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const fallback: ClamVersion = { raw: '', engine: null, signature: null };
    const finish = (v: ClamVersion) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(v);
    };
    const timer = setTimeout(() => finish(fallback), 5000);
    timer.unref?.();
    socket.setTimeout(5000);
    socket.on('timeout', () => finish(fallback));
    socket.on('error', () => finish(fallback));
    socket.connect(PORT, HOST, () => {
      const response: Buffer[] = [];
      socket.on('data', (chunk) => {
        response.push(chunk);
        const all = Buffer.concat(response);
        if (all.includes(10) || all.includes(0)) {
          clearTimeout(timer);
          const raw = all.toString('utf8').replace(/\x00/g, '').trim();
          // e.g. "ClamAV 1.4.7/28188/Thu Nov 19 06:24:39 2026"
          const m = raw.match(/ClamAV\s+([\d.]+)\/(\d+)\//);
          finish({ raw, engine: m?.[1] ?? null, signature: m?.[2] ?? null });
        }
      });
      socket.write('zVERSION\0');
    });
  });
}
