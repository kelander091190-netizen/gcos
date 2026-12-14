import type {
  MerchantEntity,
  MerchantKybSubmissionRecord,
  NaturalPerson,
  PersonRelationship,
  ReviewHistory,
  VerificationCase,
  VerificationDecision,
  VerificationEvidence,
} from './identity.types';

/**
 * Work package C persistence contract. This is a source-level port only: it
 * describes what an external persistent adapter would have to provide. The
 * production binding stays with the in-process adapter; no SQL, migration,
 * database handle or Provider connection is introduced by this file.
 */
export const IDENTITY_PERSISTENCE = Symbol('GCOS_IDENTITY_PERSISTENCE');

export interface IdentityPersistenceSnapshot {
  readonly version: 1;
  readonly entities: readonly MerchantEntity[];
  readonly persons: readonly NaturalPerson[];
  readonly relationships: readonly PersonRelationship[];
  readonly kybSubmissions: readonly MerchantKybSubmissionRecord[];
  readonly cases: readonly VerificationCase[];
  readonly evidence: readonly VerificationEvidence[];
  readonly decisions: readonly VerificationDecision[];
  readonly history: readonly ReviewHistory[];
}

export interface IdentityPersistencePort {
  readonly mode: 'IN_MEMORY_DEFAULT' | 'EXTERNAL_PERSISTENT';
  loadSnapshot(): Promise<IdentityPersistenceSnapshot>;
  saveSnapshot(snapshot: IdentityPersistenceSnapshot): Promise<void>;
}
