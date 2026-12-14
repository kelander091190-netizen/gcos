import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import { IdentityDomainError } from './identity.errors';
import {
  IDENTITY_PERSISTENCE,
  type IdentityPersistencePort,
  type IdentityPersistenceSnapshot,
} from './identity-persistence.port';
import {
  type IdentityAccessAction,
  type IdentityAccessAudit,
  type IdentityAccessResult,
  type IdentityDocumentPurpose,
  type IdentityObjectMetadata,
  type MerchantEntity,
  type MerchantKybSubmissionRecord,
  type NaturalPerson,
  type PersonRelationship,
  type ReviewHistory,
  type VerificationCase,
  type VerificationDecision,
  type VerificationEvidence,
  isSha256,
} from './identity.types';

export const IDENTITY_REPOSITORY = Symbol('GCOS_IDENTITY_REPOSITORY');
export const IDENTITY_STORAGE = Symbol('GCOS_IDENTITY_STORAGE');
export { IDENTITY_PERSISTENCE };

/**
 * Platform cross-tenant reads are not ambient. A guarded platform controller
 * must resolve this actor server-side and pass it explicitly; persistent
 * adapters refuse the read when it is absent.
 */
export interface IdentityPlatformActor {
  readonly userId: string;
  readonly role: string;
}

export interface IdentityRepositoryPort {
  upsertMerchantEntity(entity: MerchantEntity): Promise<MerchantEntity>;
  getMerchantEntity(tenantId: string, entityId: string): Promise<MerchantEntity | null>;
  listMerchantEntities(tenantId: string): Promise<MerchantEntity[]>;

  upsertNaturalPerson(person: NaturalPerson): Promise<NaturalPerson>;
  getNaturalPerson(tenantId: string, personId: string): Promise<NaturalPerson | null>;

  upsertRelationship(relationship: PersonRelationship): Promise<PersonRelationship>;
  listRelationships(
    tenantId: string,
    entityId?: string,
    personId?: string,
  ): Promise<PersonRelationship[]>;

  getKybSubmission(tenantId: string): Promise<MerchantKybSubmissionRecord | null>;
  saveKybSubmission(record: MerchantKybSubmissionRecord): Promise<MerchantKybSubmissionRecord>;

  createVerificationCase(caseRecord: VerificationCase): Promise<VerificationCase>;
  updateVerificationCase(caseRecord: VerificationCase): Promise<VerificationCase>;
  getVerificationCase(tenantId: string, caseId: string): Promise<VerificationCase | null>;
  /** Platform review resolves the tenant from the case id, never from the client. */
  getVerificationCaseById(
    caseId: string,
    platformActor?: IdentityPlatformActor,
  ): Promise<VerificationCase | null>;
  listVerificationCases(
    tenantId: string,
    type?: VerificationCase['type'],
    subjectId?: string,
  ): Promise<VerificationCase[]>;
  /** Cross-tenant read used only by the explicitly-contexted platform review API. */
  listAllVerificationCases(
    type?: VerificationCase['type'],
    platformActor?: IdentityPlatformActor,
  ): Promise<VerificationCase[]>;

  addEvidence(evidence: VerificationEvidence): Promise<VerificationEvidence>;
  listEvidence(tenantId: string, caseId?: string): Promise<VerificationEvidence[]>;

  addDecision(decision: VerificationDecision): Promise<VerificationDecision>;
  listDecisions(tenantId: string, caseId?: string): Promise<VerificationDecision[]>;

  /** Append-only: implemented without any update/delete path. */
  appendHistory(entry: ReviewHistory): Promise<ReviewHistory>;
  listHistory(tenantId: string, caseId?: string): Promise<ReviewHistory[]>;
}

export interface RegisterIdentityObjectInput {
  tenantId: string;
  caseId: string;
  purpose: IdentityDocumentPurpose;
  sha256: string;
  sizeBytes: number;
  contentType: string;
}

export interface IdentityStoragePort {
  registerObject(input: RegisterIdentityObjectInput): Promise<IdentityObjectMetadata>;
  readMetadata(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<IdentityObjectMetadata>;
  requestDownload(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<{ object_id: string; delivery_mode: 'NOT_SUPPORTED_IN_SOURCE_IMPL'; reason: string }>;
  requestExport(
    tenantId: string,
    actorRef: string,
    purpose: IdentityDocumentPurpose,
  ): Promise<{ allowed: false; reason: string }>;
  requestDelete(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<IdentityObjectMetadata>;
  listAudit(tenantId: string, actorRef?: string): Promise<IdentityAccessAudit[]>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function key(...parts: string[]): string {
  return parts.join('|');
}

/**
 * In-process mock repository. Data is lost on process restart and MUST NOT be
 * described as persistence. No SQL, database handle, Provider or file storage
 * is used.
 */
@Injectable()
export class InMemoryIdentityRepository implements IdentityRepositoryPort, IdentityPersistencePort {
  readonly mode = 'IN_MEMORY_DEFAULT' as const;
  private readonly entities = new Map<string, MerchantEntity>();
  private readonly persons = new Map<string, NaturalPerson>();
  private readonly relationships = new Map<string, PersonRelationship>();
  private readonly kybSubmissions = new Map<string, MerchantKybSubmissionRecord>();
  private readonly cases = new Map<string, VerificationCase>();
  private readonly evidence = new Map<string, VerificationEvidence>();
  private readonly decisions = new Map<string, VerificationDecision>();
  private readonly history = new Map<string, ReviewHistory>();

  async upsertMerchantEntity(entity: MerchantEntity): Promise<MerchantEntity> {
    const stored = clone(entity);
    this.entities.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async getMerchantEntity(tenantId: string, entityId: string): Promise<MerchantEntity | null> {
    const found = this.entities.get(key(tenantId, entityId));
    return found ? clone(found) : null;
  }

  async listMerchantEntities(tenantId: string): Promise<MerchantEntity[]> {
    return [...this.entities.values()]
      .filter((item) => item.tenantId === tenantId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(clone);
  }

  async upsertNaturalPerson(person: NaturalPerson): Promise<NaturalPerson> {
    const stored = clone(person);
    this.persons.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async getNaturalPerson(tenantId: string, personId: string): Promise<NaturalPerson | null> {
    const found = this.persons.get(key(tenantId, personId));
    return found ? clone(found) : null;
  }

  async upsertRelationship(relationship: PersonRelationship): Promise<PersonRelationship> {
    const stored = clone(relationship);
    this.relationships.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async listRelationships(
    tenantId: string,
    entityId?: string,
    personId?: string,
  ): Promise<PersonRelationship[]> {
    return [...this.relationships.values()]
      .filter(
        (item) =>
          item.tenantId === tenantId &&
          (!entityId || item.entityId === entityId) &&
          (!personId || item.personId === personId),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(clone);
  }

  async getKybSubmission(tenantId: string): Promise<MerchantKybSubmissionRecord | null> {
    const found = this.kybSubmissions.get(tenantId);
    return found ? clone(found) : null;
  }

  async saveKybSubmission(
    record: MerchantKybSubmissionRecord,
  ): Promise<MerchantKybSubmissionRecord> {
    const stored = clone(record);
    this.kybSubmissions.set(stored.tenantId, stored);
    return clone(stored);
  }

  async createVerificationCase(caseRecord: VerificationCase): Promise<VerificationCase> {
    const stored = clone(caseRecord);
    this.cases.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async updateVerificationCase(caseRecord: VerificationCase): Promise<VerificationCase> {
    const existing = this.cases.get(key(caseRecord.tenantId, caseRecord.id));
    if (!existing) {
      throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Verification case not found', 404);
    }
    const stored = clone(caseRecord);
    this.cases.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async getVerificationCase(tenantId: string, caseId: string): Promise<VerificationCase | null> {
    const found = this.cases.get(key(tenantId, caseId));
    return found ? clone(found) : null;
  }

  async getVerificationCaseById(caseId: string): Promise<VerificationCase | null> {
    const found = [...this.cases.values()].find((item) => item.id === caseId);
    return found ? clone(found) : null;
  }

  async listVerificationCases(
    tenantId: string,
    type?: VerificationCase['type'],
    subjectId?: string,
  ): Promise<VerificationCase[]> {
    return [...this.cases.values()]
      .filter(
        (item) =>
          item.tenantId === tenantId &&
          (!type || item.type === type) &&
          (!subjectId || item.subjectId === subjectId),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(clone);
  }

  async listAllVerificationCases(type?: VerificationCase['type']): Promise<VerificationCase[]> {
    return [...this.cases.values()]
      .filter((item) => !type || item.type === type)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(clone);
  }

  async addEvidence(evidence: VerificationEvidence): Promise<VerificationEvidence> {
    const stored = clone(evidence);
    this.evidence.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async listEvidence(tenantId: string, caseId?: string): Promise<VerificationEvidence[]> {
    return [...this.evidence.values()]
      .filter((item) => item.tenantId === tenantId && (!caseId || item.caseId === caseId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }

  async addDecision(decision: VerificationDecision): Promise<VerificationDecision> {
    const stored = clone(decision);
    this.decisions.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async listDecisions(tenantId: string, caseId?: string): Promise<VerificationDecision[]> {
    return [...this.decisions.values()]
      .filter((item) => item.tenantId === tenantId && (!caseId || item.caseId === caseId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
  }

  async appendHistory(entry: ReviewHistory): Promise<ReviewHistory> {
    const stored = clone(entry);
    if (this.history.has(key(stored.tenantId, stored.id))) {
      throw new IdentityDomainError('IDENTITY_STATE_CONFLICT', 'Review history id conflict', 409);
    }
    this.history.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async listHistory(tenantId: string, caseId?: string): Promise<ReviewHistory[]> {
    return [...this.history.values()]
      .filter((item) => item.tenantId === tenantId && (!caseId || item.caseId === caseId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(clone);
  }

  async loadSnapshot(): Promise<IdentityPersistenceSnapshot> {
    return clone({
      version: 1,
      entities: [...this.entities.values()],
      persons: [...this.persons.values()],
      relationships: [...this.relationships.values()],
      kybSubmissions: [...this.kybSubmissions.values()],
      cases: [...this.cases.values()],
      evidence: [...this.evidence.values()],
      decisions: [...this.decisions.values()],
      history: [...this.history.values()],
    });
  }

  async saveSnapshot(snapshot: IdentityPersistenceSnapshot): Promise<void> {
    if (snapshot.version !== 1) {
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Unsupported persistence snapshot',
        422,
      );
    }
    this.entities.clear();
    this.persons.clear();
    this.relationships.clear();
    this.kybSubmissions.clear();
    this.cases.clear();
    this.evidence.clear();
    this.decisions.clear();
    this.history.clear();
    for (const item of snapshot.entities)
      this.entities.set(key(item.tenantId, item.id), clone(item));
    for (const item of snapshot.persons) this.persons.set(key(item.tenantId, item.id), clone(item));
    for (const item of snapshot.relationships) {
      this.relationships.set(key(item.tenantId, item.id), clone(item));
    }
    for (const item of snapshot.kybSubmissions) this.kybSubmissions.set(item.tenantId, clone(item));
    for (const item of snapshot.cases) this.cases.set(key(item.tenantId, item.id), clone(item));
    for (const item of snapshot.evidence)
      this.evidence.set(key(item.tenantId, item.id), clone(item));
    for (const item of snapshot.decisions)
      this.decisions.set(key(item.tenantId, item.id), clone(item));
    for (const item of snapshot.history) this.history.set(key(item.tenantId, item.id), clone(item));
  }
}

const ALLOWED_CONTENT_TYPES = new Set([
  'application/json',
  'application/pdf',
  'image/png',
  'image/jpeg',
]);

/**
 * Mock identity storage. It records metadata and access audits only; it never
 * stores, returns or signs identity document bytes and never produces a public
 * download URL. It is a test adapter, not production storage.
 */
@Injectable()
export class MockIdentityStorage implements IdentityStoragePort {
  private readonly objects = new Map<string, IdentityObjectMetadata>();
  private readonly audits: IdentityAccessAudit[] = [];

  async registerObject(input: RegisterIdentityObjectInput): Promise<IdentityObjectMetadata> {
    if (!isSha256(input.sha256)) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid evidence SHA-256', 422);
    }
    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid evidence size', 422);
    }
    if (!ALLOWED_CONTENT_TYPES.has(input.contentType)) {
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Evidence content type is not permitted',
        422,
      );
    }
    const now = new Date().toISOString();
    const objectId = newUlid();
    const stored: IdentityObjectMetadata = {
      objectId,
      tenantId: input.tenantId,
      caseId: input.caseId,
      purpose: input.purpose,
      objectRef: `mock://identity/${objectId}`,
      sha256: input.sha256.toLowerCase(),
      sizeBytes: input.sizeBytes,
      contentType: input.contentType,
      version: 1,
      policyVersion: 1,
      status: 'METADATA_RECORDED',
      createdAt: now,
      updatedAt: now,
    };
    this.objects.set(key(input.tenantId, objectId), stored);
    return clone(stored);
  }

  async readMetadata(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<IdentityObjectMetadata> {
    const object = this.objects.get(key(tenantId, objectId));
    if (!object || object.caseId !== caseId || object.purpose !== purpose) {
      this.writeAudit({
        tenantId,
        actorRef,
        action: 'VERIFY',
        objectId,
        caseId,
        purpose,
        result: 'DENIED_BY_POLICY',
      });
      throw new IdentityDomainError('IDENTITY_ACCESS_DENIED', 'Identity object access denied', 403);
    }
    this.writeAudit({
      tenantId,
      actorRef,
      action: 'VERIFY',
      objectId,
      caseId,
      purpose,
      result: 'ALLOWED_METADATA',
    });
    return clone(object);
  }

  async requestDownload(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<{ object_id: string; delivery_mode: 'NOT_SUPPORTED_IN_SOURCE_IMPL'; reason: string }> {
    const object = this.objects.get(key(tenantId, objectId));
    const authorized = Boolean(object && object.caseId === caseId && object.purpose === purpose);
    this.writeAudit({
      tenantId,
      actorRef,
      action: 'DOWNLOAD',
      objectId,
      caseId,
      purpose,
      result: authorized ? 'NOT_SUPPORTED_IN_SOURCE_IMPL' : 'DENIED_BY_POLICY',
    });
    if (!authorized) {
      throw new IdentityDomainError('IDENTITY_ACCESS_DENIED', 'Identity object access denied', 403);
    }
    return {
      object_id: objectId,
      delivery_mode: 'NOT_SUPPORTED_IN_SOURCE_IMPL',
      reason: 'Identity document download is not implemented in source-only phase',
    };
  }

  async requestExport(
    tenantId: string,
    actorRef: string,
    purpose: IdentityDocumentPurpose,
  ): Promise<{ allowed: false; reason: string }> {
    this.writeAudit({
      tenantId,
      actorRef,
      action: 'EXPORT',
      objectId: null,
      caseId: null,
      purpose,
      result: 'DENIED_BY_POLICY',
    });
    return { allowed: false, reason: 'BATCH_EXPORT_DISABLED' };
  }

  async requestDelete(
    tenantId: string,
    actorRef: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<IdentityObjectMetadata> {
    const object = this.objects.get(key(tenantId, objectId));
    if (!object || object.caseId !== caseId || object.purpose !== purpose) {
      this.writeAudit({
        tenantId,
        actorRef,
        action: 'DELETE_REQUEST',
        objectId,
        caseId,
        purpose,
        result: 'DENIED_BY_POLICY',
      });
      throw new IdentityDomainError('IDENTITY_ACCESS_DENIED', 'Identity object access denied', 403);
    }
    const stored: IdentityObjectMetadata = {
      ...object,
      status: 'DELETE_REQUESTED',
      updatedAt: new Date().toISOString(),
    };
    this.objects.set(key(tenantId, objectId), stored);
    this.writeAudit({
      tenantId,
      actorRef,
      action: 'DELETE_REQUEST',
      objectId,
      caseId,
      purpose,
      result: 'REQUESTED',
    });
    return clone(stored);
  }

  async listAudit(tenantId: string, actorRef?: string): Promise<IdentityAccessAudit[]> {
    return this.audits
      .filter((item) => item.tenantId === tenantId && (!actorRef || item.actorRef === actorRef))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(clone);
  }

  private writeAudit(input: {
    tenantId: string;
    actorRef: string;
    action: IdentityAccessAction;
    objectId: string | null;
    caseId: string | null;
    purpose: IdentityDocumentPurpose | null;
    result: IdentityAccessResult;
  }): void {
    this.audits.push({
      id: newUlid(),
      tenantId: input.tenantId,
      actorRef: input.actorRef,
      action: input.action,
      objectId: input.objectId,
      caseId: input.caseId,
      purpose: input.purpose,
      result: input.result,
      policyVersion: 1,
      createdAt: new Date().toISOString(),
    });
  }
}
