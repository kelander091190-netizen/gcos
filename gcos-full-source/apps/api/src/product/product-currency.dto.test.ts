import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateProductDto, UpdateProductDto } from './product.dto';
import { ProductService } from './product.service';
import { MoneyDto, RefundRequestDto } from '../refund/refund.dto';

/**
 * P1 currency remediation — DTO validation contract, no DB required.
 *
 * Every client-writable currency field must go through the shared explicit
 * ISO-4217 table (not a bare /^[A-Z]{3}$/ regex): 'ABC', 'XXX', 'BTC' and
 * lowercase 'usd' are rejected, while real ISO codes (USD/EUR/JPY/KWD/TWD...)
 * are accepted.
 */

const STORE_ID = '01J0000000000000000000A001';

const BASE_CREATE = {
  name: 'Template',
  storeId: STORE_ID,
  amountMinor: 1999,
  pricingCurrency: 'USD',
  type: 'digital',
};

async function validateDto<T extends object>(cls: new () => T, plain: Record<string, unknown>) {
  const instance = plainToInstance(cls, plain);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

function messagesOf(errors: Awaited<ReturnType<typeof validate>>): string[] {
  return errors.flatMap((error) => [
    ...Object.values(error.constraints ?? {}),
    ...messagesOf(error.children ?? []),
  ]);
}

describe('CreateProductDto.pricingCurrency — explicit ISO-4217 allowance', () => {
  it('accepts supported ISO currencies', async () => {
    for (const currency of ['USD', 'EUR', 'JPY', 'KWD', 'CNY', 'TWD']) {
      const errors = await validateDto(CreateProductDto, {
        ...BASE_CREATE,
        pricingCurrency: currency,
      });
      expect(errors, `expected ${currency} to be accepted`).toHaveLength(0);
    }
  });

  it('rejects non-ISO and malformed currency codes with the shared message', async () => {
    for (const currency of ['ABC', 'XXX', 'BTC']) {
      const errors = await validateDto(CreateProductDto, {
        ...BASE_CREATE,
        pricingCurrency: currency,
      });
      expect(errors.length).toBeGreaterThan(0);
      const messages = messagesOf(errors);
      expect(messages.some((m) => m.includes('supported ISO-4217'))).toBe(true);
    }
    const abc = await validateDto(CreateProductDto, { ...BASE_CREATE, pricingCurrency: 'ABC' });
    expect(abc[0].constraints).toEqual({
      isSupportedCurrency: 'pricingCurrency must be a supported ISO-4217 currency code',
    });
  });

  it('rejects lowercase, empty, null, missing and numeric pricingCurrency', async () => {
    for (const bad of ['usd', '', null, 123, undefined]) {
      const plain: Record<string, unknown> = { ...BASE_CREATE };
      if (bad === undefined) {
        delete plain.pricingCurrency;
      } else {
        plain.pricingCurrency = bad;
      }
      const errors = await validateDto(CreateProductDto, plain);
      expect(errors, `expected ${JSON.stringify(bad)} to be rejected`).not.toHaveLength(0);
    }
  });
});

describe('UpdateProductDto.pricingCurrency — explicit ISO-4217 allowance', () => {
  it('accepts an update without pricingCurrency (amount-only edit)', async () => {
    const errors = await validateDto(UpdateProductDto, { amountMinor: 100 });
    expect(errors).toHaveLength(0);
  });

  it('accepts supported ISO currencies', async () => {
    for (const currency of ['USD', 'EUR', 'JPY', 'KWD', 'TWD']) {
      const errors = await validateDto(UpdateProductDto, { pricingCurrency: currency });
      expect(errors, `expected ${currency} to be accepted`).toHaveLength(0);
    }
  });

  it('rejects non-ISO and malformed currency codes', async () => {
    for (const currency of ['ABC', 'XXX', 'BTC', 'usd', '', null, 123]) {
      const errors = await validateDto(UpdateProductDto, { pricingCurrency: currency });
      expect(errors, `expected ${JSON.stringify(currency)} to be rejected`).not.toHaveLength(0);
    }
    const errors = await validateDto(UpdateProductDto, { pricingCurrency: 'ABC' });
    expect(messagesOf(errors).some((m) => m.includes('supported ISO-4217'))).toBe(true);
  });
});

describe('ProductService.assertMoney — write-side guard matches the shared table', () => {
  const service = new ProductService({} as never, {} as never, {} as never);

  it('rejects ABC / BTC before any DB access (PRODUCT_INVALID_MONEY, 400)', async () => {
    for (const currency of ['ABC', 'BTC', 'XXX', 'usd']) {
      let caught: unknown;
      try {
        await service.create('01J0000000000000000000C003', '01J0000000000000000000A001', {
          ...BASE_CREATE,
          pricingCurrency: currency,
        } as never);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(BadRequestException);
      const message = (caught as BadRequestException).message;
      expect(message).toContain('PRODUCT_INVALID_MONEY');
      expect(message).toContain('pricingCurrency must be a supported ISO-4217 currency code');
    }
  });

  it('rejects update with ABC after the tenant-scoped read (PRODUCT_INVALID_MONEY, 400)', async () => {
    const calls: string[] = [];
    const client = {
      async query(sql: string) {
        calls.push(sql.trim());
        if (/^SELECT \* FROM product/i.test(sql.trim())) {
          return {
            rowCount: 1,
            rows: [
              {
                id: 'p1',
                tenant_id: '01J0000000000000000000A001',
                store_id: '01J0000000000000000000B002',
                name: 'existing',
                description: null,
                cover_file_id: null,
                digital_file_id: null,
                category: null,
                amount_minor: '1000',
                pricing_currency: 'USD',
                type: 'digital',
                status: 'draft',
                created_at: new Date(),
                updated_at: new Date(),
                archived_at: null,
              },
            ],
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release() {
        calls.push('RELEASE');
      },
    };
    const pool = { connect: async () => client };
    const service = new ProductService(pool as never, {} as never, {} as never);

    const error = await service
      .update('01J0000000000000000000C003', '01J0000000000000000000A001', 'p1', {
        pricingCurrency: 'ABC',
      })
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).message).toContain('PRODUCT_INVALID_MONEY');
    expect((error as BadRequestException).message).toContain(
      'pricingCurrency must be a supported ISO-4217 currency code',
    );
    // The UPDATE never ran, and the connection was rolled back + released.
    expect(calls.some((sql) => /^UPDATE product/i.test(sql))).toBe(false);
    expect(calls).toContain('ROLLBACK');
    expect(calls).toContain('RELEASE');
  });
});

describe('Refund MoneyDto.currency — explicit ISO-4217 allowance', () => {
  it('accepts supported ISO currencies', async () => {
    for (const currency of ['USD', 'EUR', 'TWD']) {
      const errors = await validateDto(MoneyDto, { amount_minor: 100, currency });
      expect(errors, `expected ${currency} to be accepted`).toHaveLength(0);
    }
  });

  it('rejects non-ISO currency with the explicit message', async () => {
    const errors = await validateDto(MoneyDto, { amount_minor: 100, currency: 'ABC' });
    expect(errors).toHaveLength(1);
    expect(errors[0].constraints?.isSupportedCurrency).toBe(
      'currency must be a supported ISO-4217 currency code',
    );
  });

  it('rejects a PAY-008 refund request whose nested amount.currency is not ISO', async () => {
    const errors = await validateDto(RefundRequestDto, {
      reason: 'buyer requested',
      amount: { amount_minor: 100, currency: 'BTC' },
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(messagesOf(errors).some((m) => m.includes('supported ISO-4217'))).toBe(true);
  });
});
