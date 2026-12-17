import { Inject, Injectable, Optional } from '@nestjs/common';
import { isUlid } from '@gcos/shared';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withAuthenticatedTenant, withTenant } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { IdentityDomainError } from './identity.errors';
import {
  IDENTITY_PERSISTENCE,
  type IdentityPersistencePort,
  type IdentityPersistenceSnapshot,
} from './identity-persistence.port';
import {
  IDENTITY_REPOSITORY,
  type IdentityPlatformActor,
  type IdentityRepositoryPort,
} from './identity.repository';
import {
  type MerchantEntity,
  type MerchantKybSubmissionRecord,
  type NaturalPerson,
  type PersonRelationship,
  type ReviewHistory,
  type VerificationCase,
  type VerificationDecision,
  type VerificationEvidence,
} from './identity.types';

/**
 * Durable identity adapter. Schema comes ONLY from the unexecuted, unregistered
 * 0028 migration. This file never creates schema, opens a Provider connection,
 * returns document bytes, or grants payment/payout capability.
 *
 * Every read/write is (a) bound to a SET LOCAL tenant transaction and (b) carries
 * an explicit tenant predicate. Cross-tenant reads require a guarded platform
 * actor AND two explicit transaction-local GUCs; no ambient platform read exists.
 */
export const IDENTITY_PLATFORM_REVIEW_GUC = 'app.identity_platform_review';
export const IDENTITY_PLATFORM_ACTOR_GUC = 'app.platform_actor_id';

type DbRow = Record<string, unknown>;

const ENTITY_COLUMNS =
  'id, tenant_id, subject_type, legal_name, registration_number, country_code, ' +
  'registered_address, contact_email, created_at, updated_at';
const PERSON_COLUMNS =
  'id, tenant_id, display_name, nationality, masked_birth_date, external_subject_ref, created_at, updated_at';
const RELATIONSHIP_COLUMNS =
  'id, tenant_id, entity_id, person_id, role, scope, valid_from, valid_to, status, created_at, updated_at';
const CASE_COLUMNS =
  'id, tenant_id, type, subject_type, subject_id, state, policy_version, evidence_ids, created_at, updated_at';
const EVIDENCE_COLUMNS =
  'id, tenant_id, case_id, document_type, object_id, object_ref, sha256, size_bytes, ' +
  'content_type, version, policy_version, created_at';
const DECISION_COLUMNS =
  'id, tenant_id, case_id, outcome, reason_code, actor_ref, policy_version, created_at';
const HISTORY_COLUMNS =
  'id, tenant_id, case_id, action, from_state, to_state, actor_ref, reason_code, created_at';
const KYB_COLUMNS =
  'tenant_id, entity_id, case_id, review_state, submission_count, last_submitted_at, ' +
  'last_submission_note, last_evidence_sha256, created_at, updated_at';

function row(value: unknown): DbRow {
  if (!value || typeof value !== 'object') {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      'identity adapter: invalid DB row',
      500,
    );
  }
  return value as DbRow;
}

function str(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      `identity adapter: ${field} must be a non-empty string`,
      500,
    );
  }
  return value;
}

function nullableStr(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function integer(value: unknown, field: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      `identity adapter: ${field} must be an integer`,
      500,
    );
  }
  return parsed;
}

function iso(value: unknown, field: string): string {
  const date = value instanceof Date ? value : new Date(str(value, field));
  if (Number.isNaN(date.getTime())) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      `identity adapter: ${field} is not a timestamp`,
      500,
    );
  }
  return date.toISOString();
}

function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new IdentityDomainError(
      'IDENTITY_EVIDENCE_INVALID',
      `identity adapter: ${field} must be a text array`,
      500,
    );
  }
  return value as string[];
}

export function mapEntityRow(value: unknown): MerchantEntity {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    subjectType: (nullableStr(r.subject_type) as MerchantEntity['subjectType']) ?? 'ENTITY',
    legalName: str(r.legal_name, 'legal_name'),
    registrationNumber: nullableStr(r.registration_number),
    countryCode: str(r.country_code, 'country_code'),
    registeredAddress: str(r.registered_address, 'registered_address'),
    contactEmail: nullableStr(r.contact_email),
    createdAt: iso(r.created_at, 'created_at'),
    updatedAt: iso(r.updated_at, 'updated_at'),
  };
}

export function mapPersonRow(value: unknown): NaturalPerson {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    displayName: str(r.display_name, 'display_name'),
    nationality: nullableStr(r.nationality),
    maskedBirthDate: nullableStr(r.masked_birth_date),
    externalSubjectRef: nullableStr(r.external_subject_ref),
    createdAt: iso(r.created_at, 'created_at'),
    updatedAt: iso(r.updated_at, 'updated_at'),
  };
}

export function mapRelationshipRow(value: unknown): PersonRelationship {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    entityId: str(r.entity_id, 'entity_id'),
    personId: str(r.person_id, 'person_id'),
    role: str(r.role, 'role') as PersonRelationship['role'],
    scope: nullableStr(r.scope),
    validFrom: nullableStr(r.valid_from),
    validTo: nullableStr(r.valid_to),
    status: str(r.status, 'status') as PersonRelationship['status'],
    createdAt: iso(r.created_at, 'created_at'),
    updatedAt: iso(r.updated_at, 'updated_at'),
  };
}

export function mapCaseRow(value: unknown): VerificationCase {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    type: str(r.type, 'type') as VerificationCase['type'],
    subjectType: str(r.subject_type, 'subject_type') as VerificationCase['subjectType'],
    subjectId: str(r.subject_id, 'subject_id'),
    state: str(r.state, 'state'),
    policyVersion: integer(r.policy_version, 'policy_version'),
    evidenceIds: stringArray(r.evidence_ids, 'evidence_ids'),
    createdAt: iso(r.created_at, 'created_at'),
    updatedAt: iso(r.updated_at, 'updated_at'),
  };
}

export function mapKybSubmissionRow(value: unknown): MerchantKybSubmissionRecord {
  const r = row(value);
  return {
    tenantId: str(r.tenant_id, 'tenant_id'),
    entityId: str(r.entity_id, 'entity_id'),
    caseId: str(r.case_id, 'case_id'),
    reviewState: str(r.review_state, 'review_state') as MerchantKybSubmissionRecord['reviewState'],
    submissionCount: integer(r.submission_count, 'submission_count'),
    lastSubmittedAt: iso(r.last_submitted_at, 'last_submitted_at'),
    lastSubmissionNote: nullableStr(r.last_submission_note),
    lastEvidenceSha256: str(r.last_evidence_sha256, 'last_evidence_sha256'),
    createdAt: iso(r.created_at, 'created_at'),
    updatedAt: iso(r.updated_at, 'updated_at'),
  };
}

export function mapEvidenceRow(value: unknown): VerificationEvidence {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    caseId: str(r.case_id, 'case_id'),
    documentType: str(r.document_type, 'document_type'),
    objectId: str(r.object_id, 'object_id'),
    objectRef: str(r.object_ref, 'object_ref'),
    sha256: str(r.sha256, 'sha256'),
    sizeBytes: integer(r.size_bytes, 'size_bytes'),
    contentType: str(r.content_type, 'content_type'),
    version: integer(r.version, 'version'),
    policyVersion: integer(r.policy_version, 'policy_version'),
    createdAt: iso(r.created_at, 'created_at'),
  };
}

export function mapDecisionRow(value: unknown): VerificationDecision {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    caseId: str(r.case_id, 'case_id'),
    outcome: str(r.outcome, 'outcome') as VerificationDecision['outcome'],
    reasonCode: nullableStr(r.reason_code),
    actorRef: str(r.actor_ref, 'actor_ref'),
    policyVersion: integer(r.policy_version, 'policy_version'),
    createdAt: iso(r.created_at, 'created_at'),
  };
}

export function mapHistoryRow(value: unknown): ReviewHistory {
  const r = row(value);
  return {
    id: str(r.id, 'id'),
    tenantId: str(r.tenant_id, 'tenant_id'),
    caseId: str(r.case_id, 'case_id'),
    action: str(r.action, 'action') as ReviewHistory['action'],
    fromState: nullableStr(r.from_state),
    toState: nullableStr(r.to_state),
    actorRef: str(r.actor_ref, 'actor_ref'),
    reasonCode: nullableStr(r.reason_code),
    createdAt: iso(r.created_at, 'created_at'),
  };
}

function first<T>(value: unknown, mapper: (input: unknown) => T): T | null {
  const record = value as { rows?: unknown[] } | null;
  return record?.rows?.[0] ? mapper(record.rows[0]) : null;
}

function all<T>(value: unknown, mapper: (input: unknown) => T): T[] {
  const record = value as { rows?: unknown[] } | null;
  return (record?.rows ?? []).map(mapper);
}

function actorUserId(actorRef: string | undefined): string | undefined {
  return actorRef && isUlid(actorRef) ? actorRef : undefined;
}

function assertPlatformActor(actor: IdentityPlatformActor | undefined): IdentityPlatformActor {
  if (!actor?.userId?.trim() || !actor.role.startsWith('PLATFORM_')) {
    throw new IdentityDomainError(
      'IDENTITY_FORBIDDEN',
      'Explicit platform review actor required',
      403,
    );
  }
  return actor;
}

/** BEGIN + GUC gate. No tenant GUC is set: this is deliberately cross-tenant. */
export async function withIdentityPlatformReview<T>(
  pool: Pool,
  actor: IdentityPlatformActor | undefined,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const platform = assertPlatformActor(actor);
  return withTenant(pool, {}, async (client) => {
    await client.query('SELECT set_config($1, $2, true)', [IDENTITY_PLATFORM_REVIEW_GUC, '1']);
    await client.query('SELECT set_config($1, $2, true)', [
      IDENTITY_PLATFORM_ACTOR_GUC,
      platform.userId,
    ]);
    return fn(client);
  });
}

@Injectable()
export class PostgresIdentityRepository implements IdentityRepositoryPort, IdentityPersistencePort {
  readonly mode = 'EXTERNAL_PERSISTENT' as const;

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    // 0066: platform review reads are authorized by current_user = 'gcos_platform_app',
    // so they must run on the platform pool; tenant paths keep the shared pool.
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool?: Pool,
  ) {}

  private get reviewPool(): Pool {
    return this.platformPool ?? this.pool;
  }

  private tenantRun<T>(
    tenantId: string,
    actorRef: string | undefined,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const userId = actorUserId(actorRef);
    return userId
      ? withAuthenticatedTenant(this.pool, { tenantId, userId }, fn)
      : withTenant(this.pool, { tenantId }, fn);
  }

  async upsertMerchantEntity(entity: MerchantEntity): Promise<MerchantEntity> {
    return this.tenantRun(entity.tenantId, undefined, async (client) => {
      const result = await client.query(
        `INSERT INTO public.identity_entity
          (id, tenant_id, subject_type, legal_name, registration_number, country_code,
           registered_address, contact_email, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           subject_type = EXCLUDED.subject_type,
           legal_name = EXCLUDED.legal_name,
           registration_number = EXCLUDED.registration_number,
           country_code = EXCLUDED.country_code,
           registered_address = EXCLUDED.registered_address,
           contact_email = EXCLUDED.contact_email,
           updated_at = EXCLUDED.updated_at
         WHERE public.identity_entity.tenant_id = EXCLUDED.tenant_id
         RETURNING ${ENTITY_COLUMNS}`,
        [
          entity.id,
          entity.tenantId,
          entity.subjectType ?? 'ENTITY',
          entity.legalName,
          entity.registrationNumber,
          entity.countryCode,
          entity.registeredAddress,
          entity.contactEmail,
          entity.createdAt,
          entity.updatedAt,
        ],
      );
      return first(result, mapEntityRow)!;
    });
  }

  async getMerchantEntity(tenantId: string, entityId: string): Promise<MerchantEntity | null> {
    return this.tenantRun(tenantId, undefined, async (client) =>
      first(
        await client.query(
          `SELECT ${ENTITY_COLUMNS} FROM public.identity_entity WHERE id = $1 AND tenant_id = $2`,
          [entityId, tenantId],
        ),
        mapEntityRow,
      ),
    );
  }

  async listMerchantEntities(tenantId: string): Promise<MerchantEntity[]> {
    return this.tenantRun(tenantId, undefined, async (client) =>
      all(
        await client.query(
          `SELECT ${ENTITY_COLUMNS} FROM public.identity_entity
            WHERE tenant_id = $1 ORDER BY updated_at DESC, id ASC`,
          [tenantId],
        ),
        mapEntityRow,
      ),
    );
  }

  async upsertNaturalPerson(person: NaturalPerson): Promise<NaturalPerson> {
    return this.tenantRun(person.tenantId, undefined, async (client) =>
      first(
        await client.query(
          `INSERT INTO public.identity_person
            (id, tenant_id, display_name, nationality, masked_birth_date,
             external_subject_ref, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (id) DO UPDATE SET
             display_name = EXCLUDED.display_name,
             nationality = EXCLUDED.nationality,
             masked_birth_date = EXCLUDED.masked_birth_date,
             external_subject_ref = EXCLUDED.external_subject_ref,
             updated_at = EXCLUDED.updated_at
           WHERE public.identity_person.tenant_id = EXCLUDED.tenant_id
           RETURNING ${PERSON_COLUMNS}`,
          [
            person.id,
            person.tenantId,
            person.displayName,
            person.nationality,
            person.maskedBirthDate,
            person.externalSubjectRef,
            person.createdAt,
            person.updatedAt,
          ],
        ),
        mapPersonRow,
      )!,
    );
  }

  async getNaturalPerson(tenantId: string, personId: string): Promise<NaturalPerson | null> {
    return this.tenantRun(tenantId, undefined, async (client) =>
      first(
        await client.query(
          `SELECT ${PERSON_COLUMNS} FROM public.identity_person WHERE id = $1 AND tenant_id = $2`,
          [personId, tenantId],
        ),
        mapPersonRow,
      ),
    );
  }

  async upsertRelationship(relationship: PersonRelationship): Promise<PersonRelationship> {
    return this.tenantRun(relationship.tenantId, undefined, async (client) =>
      first(
        await client.query(
          `INSERT INTO public.identity_person_relationship
            (id, tenant_id, entity_id, person_id, role, scope, valid_from, valid_to,
             status, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (id) DO UPDATE SET
             role = EXCLUDED.role, scope = EXCLUDED.scope,
             valid_from = EXCLUDED.valid_from, valid_to = EXCLUDED.valid_to,
             status = EXCLUDED.status, updated_at = EXCLUDED.updated_at
           WHERE public.identity_person_relationship.tenant_id = EXCLUDED.tenant_id
           RETURNING ${RELATIONSHIP_COLUMNS}`,
          [
            relationship.id,
            relationship.tenantId,
            relationship.entityId,
            relationship.personId,
            relationship.role,
            relationship.scope,
            relationship.validFrom,
            relationship.validTo,
            relationship.status,
            relationship.createdAt,
            relationship.updatedAt,
          ],
        ),
        mapRelationshipRow,
      )!,
    );
  }

  async listRelationships(
    tenantId: string,
    entityId?: string,
    personId?: string,
  ): Promise<PersonRelationship[]> {
    const params: unknown[] = [tenantId];
    let sql = `SELECT ${RELATIONSHIP_COLUMNS} FROM public.identity_person_relationship WHERE tenant_id = $1`;
    if (entityId) {
      params.push(entityId);
      sql += ` AND entity_id = $${params.length}`;
    }
    if (personId) {
      params.push(personId);
      sql += ` AND person_id = $${params.length}`;
    }
    sql += ' ORDER BY updated_at DESC, id ASC';
    return this.tenantRun(tenantId, undefined, async (client) =>
      all(await client.query(sql, params), mapRelationshipRow),
    );
  }

  async getKybSubmission(tenantId: string): Promise<MerchantKybSubmissionRecord | null> {
    return this.tenantRun(tenantId, undefined, async (client) =>
      first(
        await client.query(
          `SELECT ${KYB_COLUMNS} FROM public.identity_kyb_submission WHERE tenant_id = $1`,
          [tenantId],
        ),
        mapKybSubmissionRow,
      ),
    );
  }

  async saveKybSubmission(
    record: MerchantKybSubmissionRecord,
  ): Promise<MerchantKybSubmissionRecord> {
    return this.tenantRun(record.tenantId, undefined, async (client) =>
      first(
        await client.query(
          `INSERT INTO public.identity_kyb_submission
            (tenant_id, entity_id, case_id, review_state, submission_count,
             last_submitted_at, last_submission_note, last_evidence_sha256, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (tenant_id) DO UPDATE SET
             entity_id = EXCLUDED.entity_id, case_id = EXCLUDED.case_id,
             review_state = EXCLUDED.review_state,
             submission_count = EXCLUDED.submission_count,
             last_submitted_at = EXCLUDED.last_submitted_at,
             last_submission_note = EXCLUDED.last_submission_note,
             last_evidence_sha256 = EXCLUDED.last_evidence_sha256,
             updated_at = EXCLUDED.updated_at
           WHERE public.identity_kyb_submission.tenant_id = EXCLUDED.tenant_id
           RETURNING ${KYB_COLUMNS}`,
          [
            record.tenantId,
            record.entityId,
            record.caseId,
            record.reviewState,
            record.submissionCount,
            record.lastSubmittedAt,
            record.lastSubmissionNote,
            record.lastEvidenceSha256,
            record.createdAt,
            record.updatedAt,
          ],
        ),
        mapKybSubmissionRow,
      )!,
    );
  }

  async createVerificationCase(caseRecord: VerificationCase): Promise<VerificationCase> {
    return this.tenantRun(caseRecord.tenantId, undefined, async (client) =>
      first(
        await client.query(
          `INSERT INTO public.identity_case
            (id, tenant_id, type, subject_type, subject_id, state, policy_version,
             evidence_ids, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           RETURNING ${CASE_COLUMNS}`,
          [
            caseRecord.id,
            caseRecord.tenantId,
            caseRecord.type,
            caseRecord.subjectType,
            caseRecord.subjectId,
            caseRecord.state,
            caseRecord.policyVersion,
            caseRecord.evidenceIds,
            caseRecord.createdAt,
            caseRecord.updatedAt,
          ],
        ),
        mapCaseRow,
      )!,
    );
  }

  async updateVerificationCase(caseRecord: VerificationCase): Promise<VerificationCase> {
    return this.tenantRun(caseRecord.tenantId, undefined, async (client) => {
      const result = await client.query(
        `UPDATE public.identity_case SET
           type = $3, subject_type = $4, subject_id = $5, state = $6,
           policy_version = $7, evidence_ids = $8, updated_at = $9
         WHERE id = $1 AND tenant_id = $2
         RETURNING ${CASE_COLUMNS}`,
        [
          caseRecord.id,
          caseRecord.tenantId,
          caseRecord.type,
          caseRecord.subjectType,
          caseRecord.subjectId,
          caseRecord.state,
          caseRecord.policyVersion,
          caseRecord.evidenceIds,
          caseRecord.updatedAt,
        ],
      );
      const updated = first(result, mapCaseRow);
      if (!updated) {
        throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Verification case not found', 404);
      }
      return updated;
    });
  }

  async getVerificationCase(tenantId: string, caseId: string): Promise<VerificationCase | null> {
    return this.tenantRun(tenantId, undefined, async (client) =>
      first(
        await client.query(
          `SELECT ${CASE_COLUMNS} FROM public.identity_case WHERE id = $1 AND tenant_id = $2`,
          [caseId, tenantId],
        ),
        mapCaseRow,
      ),
    );
  }

  async getVerificationCaseById(
    caseId: string,
    platformActor?: IdentityPlatformActor,
  ): Promise<VerificationCase | null> {
    return withIdentityPlatformReview(this.reviewPool, platformActor, async (client) =>
      first(
        await client.query(`SELECT ${CASE_COLUMNS} FROM public.identity_case WHERE id = $1`, [
          caseId,
        ]),
        mapCaseRow,
      ),
    );
  }

  async listVerificationCases(
    tenantId: string,
    type?: VerificationCase['type'],
    subjectId?: string,
  ): Promise<VerificationCase[]> {
    const params: unknown[] = [tenantId];
    let sql = `SELECT ${CASE_COLUMNS} FROM public.identity_case WHERE tenant_id = $1`;
    if (type) {
      params.push(type);
      sql += ` AND type = $${params.length}`;
    }
    if (subjectId) {
      params.push(subjectId);
      sql += ` AND subject_id = $${params.length}`;
    }
    sql += ' ORDER BY updated_at DESC, id ASC';
    return this.tenantRun(tenantId, undefined, async (client) =>
      all(await client.query(sql, params), mapCaseRow),
    );
  }

  async listAllVerificationCases(
    type?: VerificationCase['type'],
    platformActor?: IdentityPlatformActor,
  ): Promise<VerificationCase[]> {
    return withIdentityPlatformReview(this.reviewPool, platformActor, async (client) => {
      const result = await client.query(
        `SELECT ${CASE_COLUMNS} FROM public.identity_case
          ${type ? 'WHERE type = $1' : ''} ORDER BY updated_at DESC, id ASC`,
        type ? [type] : [],
      );
      return all(result, mapCaseRow);
    });
  }

  async addEvidence(evidence: VerificationEvidence): Promise<VerificationEvidence> {
    return this.tenantRun(evidence.tenantId, undefined, async (client) =>
      first(
        await client.query(
          `INSERT INTO public.identity_evidence
            (id, tenant_id, case_id, document_type, object_id, object_ref, sha256,
             size_bytes, content_type, version, policy_version, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           ON CONFLICT (id) DO NOTHING
           RETURNING ${EVIDENCE_COLUMNS}`,
          [
            evidence.id,
            evidence.tenantId,
            evidence.caseId,
            evidence.documentType,
            evidence.objectId,
            evidence.objectRef,
            evidence.sha256,
            evidence.sizeBytes,
            evidence.contentType,
            evidence.version,
            evidence.policyVersion,
            evidence.createdAt,
          ],
        ),
        mapEvidenceRow,
      )!,
    );
  }

  async listEvidence(tenantId: string, caseId?: string): Promise<VerificationEvidence[]> {
    const params: unknown[] = [tenantId];
    let sql = `SELECT ${EVIDENCE_COLUMNS} FROM public.identity_evidence WHERE tenant_id = $1`;
    if (caseId) {
      params.push(caseId);
      sql += ` AND case_id = $${params.length}`;
    }
    sql += ' ORDER BY created_at DESC, id ASC';
    return this.tenantRun(tenantId, undefined, async (client) =>
      all(await client.query(sql, params), mapEvidenceRow),
    );
  }

  async addDecision(decision: VerificationDecision): Promise<VerificationDecision> {
    return this.tenantRun(decision.tenantId, decision.actorRef, async (client) =>
      first(
        await client.query(
          `INSERT INTO public.identity_decision
            (id, tenant_id, case_id, outcome, reason_code, actor_ref, policy_version, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (id) DO NOTHING
           RETURNING ${DECISION_COLUMNS}`,
          [
            decision.id,
            decision.tenantId,
            decision.caseId,
            decision.outcome,
            decision.reasonCode,
            decision.actorRef,
            decision.policyVersion,
            decision.createdAt,
          ],
        ),
        mapDecisionRow,
      )!,
    );
  }

  async listDecisions(tenantId: string, caseId?: string): Promise<VerificationDecision[]> {
    const params: unknown[] = [tenantId];
    let sql = `SELECT ${DECISION_COLUMNS} FROM public.identity_decision WHERE tenant_id = $1`;
    if (caseId) {
      params.push(caseId);
      sql += ` AND case_id = $${params.length}`;
    }
    sql += ' ORDER BY created_at DESC, id ASC';
    return this.tenantRun(tenantId, undefined, async (client) =>
      all(await client.query(sql, params), mapDecisionRow),
    );
  }

  /** INSERT-only. There is no update or delete path for review history. */
  async appendHistory(entry: ReviewHistory): Promise<ReviewHistory> {
    return this.tenantRun(entry.tenantId, entry.actorRef, async (client) => {
      const result = await client.query(
        `INSERT INTO public.identity_review_history
          (id, tenant_id, case_id, action, from_state, to_state, actor_ref, reason_code, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING
         RETURNING ${HISTORY_COLUMNS}`,
        [
          entry.id,
          entry.tenantId,
          entry.caseId,
          entry.action,
          entry.fromState,
          entry.toState,
          entry.actorRef,
          entry.reasonCode,
          entry.createdAt,
        ],
      );
      const stored = first(result, mapHistoryRow);
      if (!stored) {
        throw new IdentityDomainError('IDENTITY_STATE_CONFLICT', 'Review history id conflict', 409);
      }
      return stored;
    });
  }

  async listHistory(tenantId: string, caseId?: string): Promise<ReviewHistory[]> {
    const params: unknown[] = [tenantId];
    let sql = `SELECT ${HISTORY_COLUMNS} FROM public.identity_review_history WHERE tenant_id = $1`;
    if (caseId) {
      params.push(caseId);
      sql += ` AND case_id = $${params.length}`;
    }
    sql += ' ORDER BY created_at ASC, id ASC';
    return this.tenantRun(tenantId, undefined, async (client) =>
      all(await client.query(sql, params), mapHistoryRow),
    );
  }

  /** Tenant-scoped snapshot, or an explicitly contexted platform-wide snapshot. */
  async loadSnapshot(
    tenantId?: string,
    platformActor?: IdentityPlatformActor,
  ): Promise<IdentityPersistenceSnapshot> {
    if (!tenantId) assertPlatformActor(platformActor);
    const tenants = tenantId
      ? [tenantId]
      : await withIdentityPlatformReview(this.reviewPool, platformActor, async (client) =>
          all(
            await client.query(
              'SELECT DISTINCT tenant_id FROM public.identity_case ORDER BY tenant_id ASC',
            ),
            (value) => str(row(value).tenant_id, 'tenant_id'),
          ),
        );
    const snapshots = await Promise.all(
      tenants.map(async (id): Promise<IdentityPersistenceSnapshot> => {
        const submission = await this.getKybSubmission(id);
        const persons = await this.tenantRun(id, undefined, async (client) =>
          all(
            await client.query(
              `SELECT ${PERSON_COLUMNS} FROM public.identity_person WHERE tenant_id = $1`,
              [id],
            ),
            mapPersonRow,
          ),
        );
        const relationships = await this.listRelationships(id);
        return {
          version: 1,
          entities: await this.listMerchantEntities(id),
          persons,
          relationships,
          kybSubmissions: submission ? [submission] : [],
          cases: await this.listVerificationCases(id),
          evidence: await this.listEvidence(id),
          decisions: await this.listDecisions(id),
          history: await this.listHistory(id),
        };
      }),
    );
    return {
      version: 1,
      entities: snapshots.flatMap((item) => item.entities),
      persons: snapshots.flatMap((item) => item.persons),
      relationships: snapshots.flatMap((item) => item.relationships),
      kybSubmissions: snapshots.flatMap((item) => item.kybSubmissions),
      cases: snapshots.flatMap((item) => item.cases),
      evidence: snapshots.flatMap((item) => item.evidence),
      decisions: snapshots.flatMap((item) => item.decisions),
      history: snapshots.flatMap((item) => item.history),
    };
  }

  /** Multi-tenant writes require an explicit platform review context. */
  async saveSnapshot(
    snapshot: IdentityPersistenceSnapshot,
    platformActor?: IdentityPlatformActor,
  ): Promise<void> {
    if (snapshot.version !== 1) {
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Unsupported persistence snapshot',
        422,
      );
    }
    assertPlatformActor(platformActor);
    const tenants = new Set<string>([
      ...snapshot.entities.map((item) => item.tenantId),
      ...snapshot.kybSubmissions.map((item) => item.tenantId),
      ...snapshot.cases.map((item) => item.tenantId),
    ]);
    for (const tenantId of tenants) {
      await this.tenantRun(tenantId, undefined, async (client) => {
        for (const entity of snapshot.entities.filter((item) => item.tenantId === tenantId)) {
          await client.query(
            `INSERT INTO public.identity_entity
              (id, tenant_id, subject_type, legal_name, registration_number, country_code,
               registered_address, contact_email, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (id) DO UPDATE SET legal_name = EXCLUDED.legal_name,
               updated_at = EXCLUDED.updated_at WHERE public.identity_entity.tenant_id = EXCLUDED.tenant_id`,
            [
              entity.id,
              tenantId,
              entity.subjectType ?? 'ENTITY',
              entity.legalName,
              entity.registrationNumber,
              entity.countryCode,
              entity.registeredAddress,
              entity.contactEmail,
              entity.createdAt,
              entity.updatedAt,
            ],
          );
        }
        for (const submission of snapshot.kybSubmissions.filter(
          (item) => item.tenantId === tenantId,
        )) {
          await this.saveKybSubmission(submission);
        }
        for (const caseRecord of snapshot.cases.filter((item) => item.tenantId === tenantId)) {
          await client.query(
            `INSERT INTO public.identity_case
              (id, tenant_id, type, subject_type, subject_id, state, policy_version,
               evidence_ids, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state,
               updated_at = EXCLUDED.updated_at WHERE public.identity_case.tenant_id = EXCLUDED.tenant_id`,
            [
              caseRecord.id,
              tenantId,
              caseRecord.type,
              caseRecord.subjectType,
              caseRecord.subjectId,
              caseRecord.state,
              caseRecord.policyVersion,
              caseRecord.evidenceIds,
              caseRecord.createdAt,
              caseRecord.updatedAt,
            ],
          );
        }
      });
    }
  }
}

export { IDENTITY_REPOSITORY, IDENTITY_PERSISTENCE };
