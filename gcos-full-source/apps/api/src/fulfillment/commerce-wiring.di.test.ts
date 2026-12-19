import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { Pool } from 'pg';
import { DATABASE_POOL, DatabaseModule } from '../db/database.module';
import { FulfillmentModule } from './fulfillment.module';
import { PaymentIntakeModule } from '../payment-intake/payment-intake.module';
import { FinancialObservationModule } from '../financial-ledger/observation/financial-observation.module';
import { AutoAcceptanceController } from './auto-acceptance.controller';
import { PaymentEligibilityController } from '../payment-intake/eligibility/payment-eligibility.controller';
import { ProviderKeyRotationController } from '../payment-intake/key-rotation/provider-key-rotation.controller';
import { ReconciliationCaseCommandsController } from '../financial-ledger/observation/reconciliation-case-commands.controller';
import { ProviderOnboardingAuthorization } from '../payment-intake/eligibility/provider-onboarding-authorization';
import { CatalogInternalPolicy } from '../product/catalog-internal-policy';
import { CatalogAuthorizationBoundary } from '../product/catalog-authorization-boundary';

/**
 * Task #3 wiring evidence: the three modified modules must actually compile
 * through Nest DI with every new controller/provider resolvable. DatabaseModule
 * is imported (it is the global DATABASE_POOL provider) and the pool is
 * overridden with a fake so the compile stays offline.
 */
const fakePool = () =>
  ({
    query: async () => ({ rows: [], rowCount: 0 }),
    connect: async () => ({ query: async () => ({ rows: [], rowCount: 0 }), release: () => {} }),
    end: async () => {},
  }) as unknown as Pool;

function builder(imports: unknown[]) {
  return Test.createTestingModule({ imports: [DatabaseModule, ...imports] as never })
    .overrideProvider(DATABASE_POOL)
    .useValue(fakePool());
}

describe('Task #3 module DI compile', () => {
  it('compiles FulfillmentModule with the ORD-007 acceptance controller', async () => {
    const moduleRef = await builder([FulfillmentModule]).compile();
    expect(moduleRef.get(AutoAcceptanceController, { strict: false })).toBeDefined();
    await moduleRef.close();
  });

  it('compiles PaymentIntakeModule with PAY-003/013/014 controllers', async () => {
    const moduleRef = await builder([PaymentIntakeModule]).compile();
    expect(moduleRef.get(PaymentEligibilityController, { strict: false })).toBeDefined();
    expect(moduleRef.get(ProviderKeyRotationController, { strict: false })).toBeDefined();
    expect(moduleRef.get(ProviderOnboardingAuthorization, { strict: false })).toBeDefined();
    await moduleRef.close();
  });

  it('resolves CAT-006/007/008 policy services through Nest DI', async () => {
    // ProductModule imports FileModule -> PlatformDatabaseModule (needs env),
    // so compile the two new providers directly to prove their DI is valid.
    const moduleRef = await Test.createTestingModule({
      providers: [CatalogInternalPolicy, CatalogAuthorizationBoundary],
    }).compile();
    expect(moduleRef.get(CatalogInternalPolicy, { strict: false })).toBeDefined();
    expect(moduleRef.get(CatalogAuthorizationBoundary, { strict: false })).toBeDefined();
    await moduleRef.close();
  });

  it('compiles FinancialObservationModule with FIN-003/006 controller', async () => {
    const moduleRef = await builder([FinancialObservationModule]).compile();
    expect(moduleRef.get(ReconciliationCaseCommandsController, { strict: false })).toBeDefined();
    await moduleRef.close();
  });
});
