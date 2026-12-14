import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const runtimeDir = resolve(process.cwd(), 'src/payment-intake/runtime');
const sourceFiles = readdirSync(runtimeDir)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => ({ name, content: readFileSync(resolve(runtimeDir, name), 'utf8') }));

describe('RecoveryRuntime static boundaries', () => {
  it('contains no external delivery client in production runtime files', () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
    for (const file of sourceFiles) {
      expect(file.content, file.name).not.toMatch(/\bfetch\s*\(/i);
      expect(file.content, file.name).not.toMatch(/nodemailer/i);
      expect(file.content, file.name).not.toMatch(/sendmail/i);
      expect(file.content, file.name).not.toMatch(/https?\.request\s*\(/i);
    }
  });

  it('marks the no-op transport as explicitly isolated and keeps the controller gated', () => {
    const noop = sourceFiles.find((file) => file.name === 'noop-alert.transport.ts')?.content ?? '';
    expect(noop).toContain('NOOP_NO_EXTERNAL_IO');
    expect(noop).toMatch(/no network/i);
    const controller =
      sourceFiles.find((file) => file.name === 'recovery-runtime.controller.ts')?.content ?? '';
    expect(controller).toContain("@Post('worker/run-once')");
    expect(controller).toContain('timingSafeEqual');
    expect(controller).toContain('ForbiddenException');
  });

  it('does not mention the frozen intake controller inside the new module', () => {
    const moduleSource =
      sourceFiles.find((file) => file.name === 'recovery-runtime.module.ts')?.content ?? '';
    expect(moduleSource).not.toContain('PaymentInternalController');
    expect(moduleSource).toContain('RecoveryRuntimeController');
  });
});
