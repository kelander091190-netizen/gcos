import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ReportQueryDto } from './reporting.dto';

const VALID = { from: '2026-12-01T00:00:00Z', to: '2026-12-08T00:00:00Z' };

async function errors(input: Record<string, unknown>): Promise<string[]> {
  const dto = plainToInstance(ReportQueryDto, input);
  const result = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  return result.flatMap((item) => Object.values(item.constraints ?? {}));
}

describe('Phase 13 ReportQueryDto', () => {
  it('accepts strict UTC half-open ranges and whitelisted currencies', async () => {
    expect(await errors({ ...VALID })).toEqual([]);
    expect(await errors({ ...VALID, currency: 'CNY' })).toEqual([]);
    expect(await errors({ ...VALID, currency: 'EUR' })).toEqual([]);
  });

  it('rejects non-UTC offsets, malformed instants and reversed ranges', async () => {
    expect(
      (await errors({ from: '2026-12-01T00:00:00+08:00', to: VALID.to })).length,
    ).toBeGreaterThan(0);
    expect((await errors({ from: '2026-12-01', to: VALID.to })).length).toBeGreaterThan(0);
    expect((await errors({ from: VALID.to, to: VALID.from })).length).toBeGreaterThan(0);
    expect((await errors({ from: VALID.from, to: VALID.from })).length).toBeGreaterThan(0);
  });

  it('rejects currency outside the whitelist', async () => {
    const messages = await errors({ ...VALID, currency: 'BTC' });
    expect(messages.join(' ')).toContain('USD/CNY/EUR');
  });

  it('rejects tenant/scope/actor override fields before the handler', async () => {
    const messages = await errors({ ...VALID, tenantId: '01J00000000000000000000001' });
    expect(messages.join(' ')).toMatch(/tenantId|property tenantId/i);
    const scopeMessages = await errors({ ...VALID, scope: 'PLATFORM' });
    expect(scopeMessages.join(' ')).toMatch(/scope/i);
  });
});
