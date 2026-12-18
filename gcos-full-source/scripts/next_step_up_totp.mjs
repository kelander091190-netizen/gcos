#!/usr/bin/env node
// Test-only TOTP generator for isolated Step-up HTTP verification.
// Implements the same RFC6238 HMAC-SHA1 / 30s / 6-digit rule as
// apps/api/src/auth/phase1-crypto.ts (no source change, no external dep).
import { createHmac } from 'node:crypto';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function decode(secret) {
  const s = secret.replace(/=+$/, '').toUpperCase();
  let bits = '';
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('bad base32 char ' + ch);
    bits += i.toString(2).padStart(5, '0');
  }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
const secret = process.argv[2];
if (!secret) { console.error('usage: node next_step_up_totp.mjs <BASE32_SECRET>'); process.exit(2); }
const step = Math.floor(Date.now() / 1000 / 30);
const buf = Buffer.alloc(8);
buf.writeBigUInt64BE(BigInt(step));
const h = createHmac('sha1', decode(secret)).update(buf).digest();
const off = h[h.length - 1] & 0x0f;
const code = (((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff)) % 1000000;
console.log(String(code).padStart(6, '0'));
