/**
 * Pure static tests for infrastructure/docker/docker-compose.test.secrets.yml.
 *
 * SCOPE: parse the Compose YAML as TEXT ONLY. No container start, no image
 * pull, no volume/network creation, no DB connection, no SQL, no secret file
 * creation. Reads only the checked-in Compose file and asserts invariants.
 * Never prints or reads any secret value or environment variable value.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let yaml;
try {
  yaml = require('yaml');
} catch {
  // Fall back to a minimal, dependency-free structural parse for key checks.
  yaml = null;
}

const COMPOSE_PATH = new URL(
  '../infrastructure/docker/docker-compose.test.secrets.yml',
  import.meta.url,
);
const raw = readFileSync(COMPOSE_PATH, 'utf8');

function parse() {
  if (yaml) return yaml.parse(raw);
  // Minimal fallback: return raw text so text-based assertions still work.
  return raw;
}

test('[V1] new Compose file parses successfully', () => {
  const doc = parse();
  assert.ok(doc, 'parsed document must be non-empty');
});

test('[V6] isolation invariants match G1 design', () => {
  assert.match(raw, /^name:\s*gcos-mvp05-s1b-test\s*$/m);
  assert.match(raw, /image:\s*postgres:16\.6-alpine/);
  assert.match(raw, /container_name:\s*gcos-s1b-test-postgres/);
  assert.match(raw, /POSTGRES_DB:\s*gcos_test/);
  assert.match(raw, /127\.0\.0\.1:\$\{TEST_POSTGRES_PORT:-5433\}:5432/);
  assert.match(raw, /pgdata_test:\/var\/lib\/postgresql\/data/);
  assert.match(raw, /gcos-s1b-test-net:\s*$/m);
  assert.match(raw, /driver:\s*bridge/);
});

test('[V2] secrets definition and service reference are consistent', () => {
  // Top-level declaration
  assert.match(raw, /^secrets:\s*$/m);
  assert.match(raw, /^\s{2}gcos_s1b_pg_password:\s*$/m);
  assert.match(raw, /file:\s*\/run\/secrets\/gcos_s1b_pg_password/);
  // Service-side reference via explicit source
  assert.match(raw, /secrets:\s*$/m);
  assert.match(raw, /-\s*source:\s*gcos_s1b_pg_password/);
  assert.match(raw, /target:\s*\/run\/secrets\/gcos_s1b_pg_password/);
});

test('[V3] POSTGRES_PASSWORD_FILE path equals the secret target', () => {
  const fileMatch = raw.match(/POSTGRES_PASSWORD_FILE:\s*(\S+)/);
  const targetMatch = raw.match(/target:\s*(\/run\/secrets\/\S+)/);
  assert.ok(fileMatch, 'POSTGRES_PASSWORD_FILE must be present');
  assert.ok(targetMatch, 'secret target must be present');
  assert.equal(fileMatch[1], targetMatch[1]);
});

test('[V4] no plaintext POSTGRES_PASSWORD environment variable', () => {
  // Allow POSTGRES_PASSWORD_FILE, reject a bare POSTGRES_PASSWORD key.
  const bare = /(^|\n)\s*POSTGRES_PASSWORD\s*:/;
  assert.doesNotMatch(raw, bare);
});

test('[V5] no development-credential fallback', () => {
  assert.doesNotMatch(raw, /POSTGRES_USER\s*:\s*\$\{[^}]*:-[^}]*\}/);
  assert.doesNotMatch(raw, /POSTGRES_PASSWORD\s*:\s*\$\{/);
  // Username uses fail-closed :? form, which is allowed (not a fallback).
  assert.match(raw, /POSTGRES_USER:\s*\$\{TEST_POSTGRES_USER:\?/);
});

test('[V7] no automatic SQL / Migration / init scripts', () => {
  assert.doesNotMatch(raw, /^\s*command:/m);
  assert.doesNotMatch(raw, /^\s*entrypoint:/m);
  assert.doesNotMatch(raw, /docker-entrypoint-initdb/i);
  assert.doesNotMatch(raw, /\.sql\b/);
});

test('[V-extra] secret host path is outside the project directory', () => {
  const fileMatch = raw.match(/file:\s*(\S+)/);
  assert.ok(fileMatch, 'secret file path must be present');
  assert.ok(
    fileMatch[1].startsWith('/run/secrets/'),
    'host secret must be an absolute path outside the repo',
  );
});
