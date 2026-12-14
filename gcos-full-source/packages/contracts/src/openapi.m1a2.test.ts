import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const specPath = resolve(__dirname, '..', 'openapi.m1a2.yaml');
const spec = readFileSync(specPath, 'utf8');

describe('openapi.m1a2.yaml structure', () => {
  it('declares OpenAPI 3.1.0', () => {
    expect(spec).toMatch(/^openapi:\s*3\.1\.0/m);
  });

  it('has M1-A.2 title and version', () => {
    expect(spec).toMatch(/title:.*M1-A\.2/);
    expect(spec).toMatch(/version:\s*0\.2\.0-m1a2/);
  });

  it('declares NO paths (T-A1-01 authorizes contracts only, no endpoints)', () => {
    expect(spec).toMatch(/^paths:\s*\{\}\s*$/m);
  });

  it('states the frozen skeleton is unchanged', () => {
    expect(spec).toMatch(/NOT a diff of the frozen M0 skeleton/);
  });
});

describe('payment contract schemas', () => {
  it('declares the full frozen PaymentState vocabulary', () => {
    for (const state of [
      'created',
      'requires_payment',
      'requires_action',
      'processing',
      'succeeded',
      'failed',
      'cancelled',
      'expired',
      'unknown_review',
      'needs_review',
      'refund_pending',
      'refunded',
      'partially_refunded',
      'disputed',
    ]) {
      expect(spec, `missing payment state ${state}`).toMatch(new RegExp(`\\b${state}\\b`));
    }
  });

  it('declares PaymentContext / PaymentIntent / MoneyMinor schemas', () => {
    for (const schema of ['PaymentContext:', 'PaymentIntent:', 'MoneyMinor:']) {
      expect(spec).toContain(schema);
    }
  });

  it('uses integer int64 for amount_minor (no IEEE-754 float)', () => {
    // D-01: MoneyMinor now expresses amount_minor in multiline form with an
    // explicit safe-integer maximum. The type/format check is preserved (this
    // is a strengthening, not a relaxation of the original 16-item check).
    expect(spec).toMatch(/amount_minor:\s*\n?\s*type:\s*integer/);
    expect(spec).toMatch(/format:\s*int64/);
  });

  it('declares the D-01 safe-integer maximum 9007199254740991', () => {
    expect(spec).toContain('maximum: 9007199254740991');
    expect(spec).toContain('minimum: 0');
  });

  it('marks provider_event process_state / signature_result as OPEN (D-03)', () => {
    expect(spec).toContain('OPEN-M1A2-02');
    expect(spec).toContain('CANDIDATE / NOT frozen');
  });

  it('marks PaymentContext required idempotency_key and is_test', () => {
    const ctxBlock = spec.slice(spec.indexOf('PaymentContext:'), spec.indexOf('PaymentIntent:'));
    expect(ctxBlock).toContain('idempotency_key');
    expect(ctxBlock).toContain('is_test');
  });
});

describe('webhook contract schemas', () => {
  it('declares only the payment-subset event types', () => {
    const block = spec.slice(spec.indexOf('WebhookEventType:'), spec.indexOf('SignatureResult:'));
    expect(block).toContain('E-03');
    expect(block).toContain('E-04');
    expect(block).toContain('E-05');
  });

  it('marks mock_ namespace and persist-then-ACK semantics', () => {
    expect(spec).toMatch(/mock_ namespace prefix/);
    expect(spec).toMatch(/does not imply business side effects/);
  });

  it('distinguishes provider_event from inbox and consumer_receipt', () => {
    expect(spec).toMatch(/Distinct from internal inbox and consumer_receipt/);
  });
});

describe('refund exclusion (DR-M1A2-002 OPEN)', () => {
  it('declares no Refund schema name', () => {
    expect(spec).not.toMatch(/^\s*Refund\w*:\s*$/m);
  });

  it('declares no E-06/E-07 refund event types in the enum', () => {
    const enumLine = spec.match(/WebhookEventType:[\s\S]*?enum:\s*\[([^\]]*)\]/)?.[1] ?? '';
    expect(enumLine).not.toContain('E-06');
    expect(enumLine).not.toContain('E-07');
    expect(enumLine.trim()).toBe('E-03, E-04, E-05');
  });

  it('keeps REFUND_NOT_ALLOWED only as a frozen error code', () => {
    expect(spec).toContain('REFUND_NOT_ALLOWED');
    expect(spec).toMatch(/NOT declared: refund schemas\/APIs/);
  });
});

describe('traceability', () => {
  it('attaches x-trace to every component schema', () => {
    const traces = spec.match(/x-trace:/g) ?? [];
    const schemaHeaders = spec.match(/^    [A-Z][A-Za-z]+:\s*$/gm) ?? [];
    expect(traces.length).toBeGreaterThanOrEqual(schemaHeaders.length);
  });

  it('references PRD and frozen docs in x-trace', () => {
    expect(spec).toMatch(/x-trace:.*PRD/);
    expect(spec).toMatch(/x-trace:.*docs\//);
  });
});
