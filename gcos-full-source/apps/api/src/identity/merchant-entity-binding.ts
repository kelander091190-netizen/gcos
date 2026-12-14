import { Injectable } from '@nestjs/common';
import { isUlid } from '@gcos/shared';
import { IdentityDomainError } from './identity.errors';
import { INTERNAL_SIMULATION_MARKERS, type InternalSimulationMarkers } from './identity.types';

/**
 * Source-level merchant entity binding. It records which KYB entity is bound
 * to an authenticated tenant in this in-process implementation. It does NOT
 * activate the merchant, grant payment/payout capability or touch any ledger.
 */
export type MerchantEntityBindingStatus = 'ACTIVE' | 'INACTIVE';

export interface MerchantEntityBinding {
  id: string;
  tenantId: string;
  entityId: string;
  status: MerchantEntityBindingStatus;
  source: 'INTERNAL_SIMULATION';
  createdAt: string;
  updatedAt: string;
}

export interface MerchantEntityBindingView extends InternalSimulationMarkers {
  binding_id: string;
  tenant_id: string;
  entity_id: string;
  status: MerchantEntityBindingStatus;
  storage_mode: 'NON_PERSISTENT_MOCK';
  note: string;
}

export const MERCHANT_ENTITY_BINDING = Symbol('GCOS_MERCHANT_ENTITY_BINDING');

export interface MerchantEntityBindingPort {
  getBinding(tenantId: string): Promise<MerchantEntityBinding | null>;
  upsertBinding(binding: MerchantEntityBinding): Promise<MerchantEntityBinding>;
  /** Explicit unbind. No hard delete of identity entities or audit rows. */
  deleteBinding(tenantId: string): Promise<boolean>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

@Injectable()
export class InMemoryMerchantEntityBinding implements MerchantEntityBindingPort {
  private readonly bindings = new Map<string, MerchantEntityBinding>();

  async getBinding(tenantId: string): Promise<MerchantEntityBinding | null> {
    const found = this.bindings.get(tenantId);
    return found ? clone(found) : null;
  }

  async upsertBinding(binding: MerchantEntityBinding): Promise<MerchantEntityBinding> {
    if (!isUlid(binding.tenantId) || !isUlid(binding.entityId)) {
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Invalid binding identifiers',
        422,
      );
    }
    const existing = this.bindings.get(binding.tenantId);
    const stored = clone({
      ...binding,
      id: existing?.id ?? binding.id,
      createdAt: existing?.createdAt ?? binding.createdAt,
    });
    this.bindings.set(binding.tenantId, stored);
    return clone(stored);
  }

  async deleteBinding(tenantId: string): Promise<boolean> {
    if (!isUlid(tenantId)) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid tenant identifier', 422);
    }
    return this.bindings.delete(tenantId);
  }
}

export function toMerchantEntityBindingView(
  binding: MerchantEntityBinding,
): MerchantEntityBindingView {
  return {
    binding_id: binding.id,
    tenant_id: binding.tenantId,
    entity_id: binding.entityId,
    status: binding.status,
    storage_mode: 'NON_PERSISTENT_MOCK',
    ...INTERNAL_SIMULATION_MARKERS,
    note: 'Internal simulation entity binding only. No merchant activation, payment or payout capability is granted.',
  };
}
