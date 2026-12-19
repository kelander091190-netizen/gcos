'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const BUILD = process.env.GCOS_E2E_BUILD || 'I:/.gcos_api_nest_build_commerce_full';
process.env.NODE_PATH = path.join(ROOT, 'apps/api/node_modules');
require('module').Module._initPaths();

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function uid() { const b = crypto.randomBytes(26); let s = ''; for (let i = 0; i < 26; i += 1) s += CROCKFORD[b[i] % 32]; return s; }
function envValues() {
  const out = {};
  for (const line of fs.readFileSync('<USER_HOME>/.gcos_pg16_env/db.env', 'utf8').split(/\r?\n/)) {
    const t = line.trim(); if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('='); out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}
async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const quoteErrors = require(path.join(BUILD, 'quote/quote-error.js'));
  const originalMapQuoteError = quoteErrors.mapQuoteError;
  quoteErrors.mapQuoteError = (e, requestId) => {
    console.error('MAPPED_FROM_RAW', JSON.stringify({ message: e && e.message, code: e && e.code, detail: e && e.detail, stack: e && e.stack }, null, 2));
    return originalMapQuoteError(e, requestId);
  };
  const { QuoteService } = require(path.join(BUILD, 'quote/quote.service.js'));
  const env = envValues();
  const admin = new Pool({ host: '127.0.0.1', port: 55432, user: 'gcos_test_admin', password: env.POSTGRES_PASSWORD, database: 'gcos_fl_pg16_rt_001', ssl: false });
  const app = new Pool({ host: '127.0.0.1', port: 55432, user: 'gcos_app', password: env.APP_PASSWORD, database: 'gcos_fl_pg16_rt_001', ssl: false });
  const tenantId = uid(); const ownerId = uid(); const storeId = uid(); const productId = uid(); const fileId = uid();
  await admin.query(`INSERT INTO app_user (id,email,password_hash) VALUES ($1,$2,'e2e') ON CONFLICT (id) DO NOTHING`, [ownerId, `diag-${ownerId.toLowerCase()}@example.com`]);
  await admin.query(`INSERT INTO approved_currency (code,created_by) VALUES ('USD',$1) ON CONFLICT (code) DO NOTHING`, [ownerId]);
  await admin.query(`INSERT INTO tenant (id,owner_user_id,name,status) VALUES ($1,$2,'diag','active') ON CONFLICT (id) DO NOTHING`, [tenantId, ownerId]);
  await admin.query(`INSERT INTO file_object (id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status,final_object_key,final_version_id,final_sha256,final_size_bytes) VALUES ($1,$2,$3,$4,'digital_delivery','d.bin','application/octet-stream',10,'available','clean',$5,$6,repeat('a',64),10) ON CONFLICT (id) DO NOTHING`, [fileId, tenantId, ownerId, `in-${uid()}`, `obj-${uid()}`, uid()]);
  await admin.query(`INSERT INTO store (id,tenant_id,name,slug,is_public) VALUES ($1,$2,'diag',$3,true) ON CONFLICT (id) DO NOTHING`, [storeId, tenantId, `diag-${uid().toLowerCase()}`]);
  await admin.query(`INSERT INTO product (id,tenant_id,store_id,name,amount_minor,pricing_currency,type,status,digital_file_id) VALUES ($1,$2,$3,'diag',12345,'USD','digital','active',$4) ON CONFLICT (id) DO NOTHING`, [productId, tenantId, storeId, fileId]);
  try {
    const svc = new QuoteService(app);
    const out = await svc.createQuote(
      { productId, idempotencyKey: `diag-${uid()}`, regionCode: 'US' },
      { userId: ownerId, tenantId, role: 'owner', sessionId: uid() },
      `diag-${uid()}`,
    );
    console.log('QUOTE_SERVICE_OK', JSON.stringify({ quoteId: out.quoteId, status: out.status, currency: out.pricingCurrency }, null, 2));
  } catch (e) {
    console.error('RAW_ERROR', JSON.stringify({ message: e && e.message, code: e && e.code, constraint: e && e.constraint, detail: e && e.detail, hint: e && e.hint }, null, 2));
  }
  await admin.end(); await app.end();
}
function sha(v) { return crypto.createHash('sha256').update(String(v)).digest('hex'); }
main().catch((e) => { console.error(e); process.exit(1); });
