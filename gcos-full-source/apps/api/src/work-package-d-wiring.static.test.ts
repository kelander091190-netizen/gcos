import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(process.cwd(), 'src');
const read = (relative: string) => readFileSync(resolve(src, relative), 'utf8');

const apiMain = read('main.ts');
const appModule = read('app.module.ts');
const workerMain = readFileSync(resolve(process.cwd(), '../worker/src/main.ts'), 'utf8');

describe('Work package D wiring boundaries', () => {
  it('wires the new modules at the composition root without touching process entry points', () => {
    expect(appModule).toContain('RecoveryRuntimeModule');
    expect(appModule).toContain('FinancialObservationModule');
    expect(appModule).toContain('FinancialRecoveryModule');
    expect(appModule).toContain('PaymentIntakeModule');
    expect(appModule).toContain('FinancialLedgerModule');
    expect(appModule).toContain('RefundModule');
    expect(appModule).toContain('IdentityModule');
    expect(appModule).toContain('OrderBindingModule');
    expect(apiMain).not.toMatch(/RecoveryRuntime|FinancialObservation|RecoveryOrchestrator/);
    expect(workerMain).not.toMatch(/PaymentRecovery|AlertOutbox|LedgerRecovery/);
  });

  it('provides self-contained modules and declared routes', () => {
    expect(existsSync(resolve(src, 'payment-intake/runtime/recovery-runtime.module.ts'))).toBe(
      true,
    );
    expect(
      existsSync(resolve(src, 'financial-ledger/observation/financial-observation.module.ts')),
    ).toBe(true);
    expect(read('payment-intake/runtime/recovery-runtime.controller.ts')).toContain(
      'worker/run-once',
    );
    const observation = read('financial-ledger/observation/financial-observation.controller.ts');
    expect(observation).toContain("@Controller('platform')");
    expect(observation).toContain("@Get('financial-observation')");
    expect(observation).toContain('platform:ledger:read');
  });
});
