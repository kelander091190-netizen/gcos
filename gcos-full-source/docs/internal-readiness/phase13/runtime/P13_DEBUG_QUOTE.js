'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = '<AUTHORITY_WORKSPACE>';
const BUILD = path.join(ROOT, 'apps/api/dist');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
process.env.NODE_PATH = path.join(ROOT, 'apps/api/node_modules');
require('module').Module._initPaths();

function envValues() {
  const out = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

async function main() {
  require('reflect-metadata');
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const env = envValues();
  const rawPool = new Pool({
    host: '127.0.0.1', port: 55432, user: 'gcos_app', password: env.APP_PASSWORD,
    database: 'gcos_phase8_e2e_pg16_rt_001', ssl: false, max: 2,
  });
  const logQuery = (label, text) => {
    const sql = typeof text === 'string' ? text : text && text.text ? text.text : String(text);
    console.error(`[${label}] ${sql.replace(/\s+/g, ' ').slice(0, 260)}`);
  };
  const wrapClient = (client) => new Proxy(client, {
    get(target, prop) {
      if (prop !== 'query') {
        const value = target[prop];
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return async (...args) => {
        logQuery('QUERY', args[0]);
        try { return await target.query(...args); }
        catch (error) {
          console.error('QUERY_ERROR', JSON.stringify({
            message: error && error.message ? error.message : String(error),
            code: error && error.code ? error.code : null,
            detail: error && error.detail ? error.detail : null,
            constraint: error && error.constraint ? error.constraint : null,
          }));
          throw error;
        }
      };
    },
  });
  const pool = new Proxy(rawPool, {
    get(target, prop) {
      if (prop === 'connect') return async () => wrapClient(await target.connect());
      if (prop !== 'query') {
        const value = target[prop];
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return async (...args) => {
        logQuery('POOL_QUERY', args[0]);
        try { return await target.query(...args); }
        catch (error) {
          console.error('POOL_QUERY_ERROR', JSON.stringify({
            message: error && error.message ? error.message : String(error),
            code: error && error.code ? error.code : null,
            detail: error && error.detail ? error.detail : null,
          }));
          throw error;
        }
      };
    },
  });

  const { QuoteService } = require(path.join(BUILD, 'quote/quote.service.js'));
  const { CategoryPolicyService } = require(path.join(BUILD, 'product/category-policy.service.js'));
  const quotes = new QuoteService(pool, new CategoryPolicyService(pool));
  const tenantId = 'VNMJ9SCAH5230QMY7EZBHR2Y16';
  const productId = '01M96Q7EW0D76XZRWSKWTENE2P';
  const auth = { userId: '01M96Q7EW0D76XZRWSKWTENE2Z', tenantId, role: 'owner', sessionId: '01M96Q7EW0D76XZRWSKWTENE2Y' };
  try {
    const out = await quotes.createQuote({ productId, idempotencyKey: `debug-${Date.now()}`, regionCode: 'US' }, auth, 'debug-quote');
    console.log('QUOTE_RESULT', JSON.stringify({ quoteId: out.quoteId, status: out.status }));
  } catch (error) {
    console.error('QUOTE_OUTER_ERROR', error && error.stack ? error.stack : String(error));
    if (error && error.response && error.response.data) console.error('QUOTE_BODY', JSON.stringify(error.response.data));
  } finally {
    await rawPool.end();
  }
}
main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
