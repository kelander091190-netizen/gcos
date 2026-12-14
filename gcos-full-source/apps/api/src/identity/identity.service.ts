import { Inject, Injectable } from '@nestjs/common';
import { isUlid, newUlid } from '@gcos/shared';
import { IdentityDomainError } from './identity.errors';
import {
  type IdentityAccessAuditView,
  type IdentityCaseType,
  type IdentityCaseView,
  type IdentityDocumentPurpose,
  type IdentityObjectMetadata,
  type IdentityObjectLifecycleView,
  type IdentityPayoutEligibilityView,
  type IdentityRelationshipView,
  type MerchantSubjectProfileView,
  type MerchantSubjectType,
  type KycState,
  type KybReviewState,
  type MerchantKybHistoryEntry,
  type MerchantKybStatusView,
  type NaturalPerson,
  type PersonRelationshipRole,
  type PersonRelationshipStatus,
  type PlatformIdentityCaseSummary,
  type ReviewAction,
  type VerificationDecisionOutcome,
  INTERNAL_SIMULATION_MARKERS,
  MERCHANT_SUBJECT_TYPES,
  displayKybState,
  isAllowedKycTransition,
  isAllowedPlatformKybTransition,
  sha256Json,
} from './identity.types';
import {
  MERCHANT_ENTITY_BINDING,
  InMemoryMerchantEntityBinding,
  toMerchantEntityBindingView,
  type MerchantEntityBindingPort,
  type MerchantEntityBindingView,
} from './merchant-entity-binding';
import {
  IDENTITY_REPOSITORY,
  IDENTITY_STORAGE,
  type IdentityPlatformActor,
  type IdentityRepositoryPort,
  type IdentityStoragePort,
} from './identity.repository';

interface EntityInput {
  legalName: string;
  registrationNumber?: string | null;
  countryCode: string;
  registeredAddress: string;
  contactEmail?: string | null;
  subjectType?: MerchantSubjectType;
}

interface NormalizedEntityInput {
  legalName: string;
  registrationNumber: string | null;
  countryCode: string;
  registeredAddress: string;
  contactEmail: string | null;
}

interface NaturalPersonInput {
  displayName: string;
  nationality?: string | null;
  maskedBirthDate?: string | null;
  externalSubjectRef?: string | null;
}

interface RelationshipInput {
  entityId: string;
  personId: string;
  role: PersonRelationshipRole;
  scope?: string | null;
  validFrom?: string | null;
  validTo?: string | null;
}

/**
 * Source-level identity domain service.
 *
 * Every mutation is in-process and non-persistent. This service does not open
 * a database connection, execute SQL, call a Provider, handle real identity
 * documents, or grant payment/settlement/payout capability.
 */
@Injectable()
export class IdentityService {
  constructor(
    @Inject(IDENTITY_REPOSITORY) private readonly repository: IdentityRepositoryPort,
    @Inject(IDENTITY_STORAGE) private readonly storage: IdentityStoragePort,
    @Inject(MERCHANT_ENTITY_BINDING)
    private readonly bindings: MerchantEntityBindingPort = new InMemoryMerchantEntityBinding(),
  ) {}

  async getKybStatus(tenantId: string, actorRole: string): Promise<MerchantKybStatusView> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const submission = await this.repository.getKybSubmission(tenantId);
    return this.toKybStatus(tenantId, submission);
  }

  async submitKyb(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: EntityInput & { note?: string | null; supplement?: boolean },
  ): Promise<MerchantKybStatusView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);

    const normalized = this.normalizeEntityInput(input);
    const note = this.optionalText(input.note, 500, 'note');
    const previous = await this.repository.getKybSubmission(tenantId);
    if (previous?.reviewState === 'APPROVED' || previous?.reviewState === 'REJECTED') {
      throw new IdentityDomainError(
        'IDENTITY_STATE_CONFLICT',
        'Final KYB decisions cannot be reopened by merchant submission',
        422,
      );
    }

    const now = new Date().toISOString();
    const nextCount = (previous?.submissionCount ?? 0) + 1;
    const entityId = previous?.entityId ?? newUlid();
    const caseId = previous?.caseId ?? newUlid();

    await this.repository.upsertMerchantEntity({
      id: entityId,
      tenantId,
      ...normalized,
      createdAt: previous ? now : now,
      updatedAt: now,
    });
    await this.bindings.upsertBinding({
      id: newUlid(),
      tenantId,
      entityId,
      status: 'ACTIVE',
      source: 'INTERNAL_SIMULATION',
      createdAt: now,
      updatedAt: now,
    });

    let caseRecord = await this.repository.getVerificationCase(tenantId, caseId);
    if (!caseRecord) {
      caseRecord = await this.repository.createVerificationCase({
        id: caseId,
        tenantId,
        type: 'KYB',
        subjectType: 'ENTITY',
        subjectId: entityId,
        state: 'NOT_SUBMITTED',
        policyVersion: 1,
        evidenceIds: [],
        createdAt: now,
        updatedAt: now,
      });
    }

    const submissionPayload = {
      ...normalized,
      note,
      supplement: Boolean(input.supplement),
      submissionCount: nextCount,
    };
    const digest = sha256Json(submissionPayload);
    const object = await this.storage.registerObject({
      tenantId,
      caseId,
      purpose: 'KYB_VERIFICATION',
      sha256: digest,
      sizeBytes: Buffer.byteLength(JSON.stringify(submissionPayload), 'utf8'),
      contentType: 'application/json',
    });
    await this.repository.addEvidence({
      id: newUlid(),
      tenantId,
      caseId,
      documentType: 'KYB_SUBMISSION_FORM',
      objectId: object.objectId,
      objectRef: object.objectRef,
      sha256: object.sha256,
      sizeBytes: object.sizeBytes,
      contentType: object.contentType,
      version: object.version,
      policyVersion: object.policyVersion,
      createdAt: now,
    });

    await this.repository.updateVerificationCase({
      ...caseRecord,
      subjectId: entityId,
      state: 'PENDING',
      evidenceIds: [...caseRecord.evidenceIds, object.objectId],
      updatedAt: now,
    });

    await this.repository.appendHistory({
      id: newUlid(),
      tenantId,
      caseId,
      action: previous ? 'MERCHANT_SUPPLEMENTED' : 'MERCHANT_SUBMITTED',
      fromState: previous?.reviewState ?? 'NOT_SUBMITTED',
      toState: 'PENDING',
      actorRef,
      reasonCode: note,
      createdAt: now,
    });

    const submission = await this.repository.saveKybSubmission({
      tenantId,
      entityId,
      caseId,
      reviewState: 'PENDING',
      submissionCount: nextCount,
      lastSubmittedAt: now,
      lastSubmissionNote: note,
      lastEvidenceSha256: digest,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    });

    return this.toKybStatus(tenantId, submission);
  }

  /** Supplement after NEEDS_INFO. Terminal decisions stay final. */
  async supplementKyb(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: EntityInput & { note: string },
  ): Promise<MerchantKybStatusView> {
    return this.submitKyb(tenantId, actorRef, actorRole, { ...input, supplement: true });
  }

  /** Explicit resubmission path. It reuses the unchanged five-state KYB model. */
  async resubmitKyb(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: EntityInput & { note: string },
  ): Promise<MerchantKybStatusView> {
    return this.submitKyb(tenantId, actorRef, actorRole, { ...input, supplement: true });
  }

  async getMerchantEntityBinding(
    tenantId: string,
    actorRole: string,
  ): Promise<MerchantEntityBindingView | null> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const binding = await this.bindings.getBinding(tenantId);
    return binding ? toMerchantEntityBindingView(binding) : null;
  }

  async getKybHistory(tenantId: string, actorRole: string): Promise<MerchantKybHistoryEntry[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const submission = await this.repository.getKybSubmission(tenantId);
    const history = await this.repository.listHistory(tenantId, submission?.caseId);
    return history.map((entry) => ({
      id: entry.id,
      action: entry.action,
      from_state: entry.fromState,
      to_state: entry.toState,
      reason_code: entry.reasonCode,
      actor_ref: entry.actorRef,
      created_at: entry.createdAt,
    }));
  }

  async upsertMerchantEntity(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: EntityInput,
  ): Promise<{ id: string; legal_name: string; country_code: string }> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const normalized = this.normalizeEntityInput(input);
    const now = new Date().toISOString();
    const entity = await this.repository.upsertMerchantEntity({
      id: newUlid(),
      tenantId,
      ...normalized,
      createdAt: now,
      updatedAt: now,
    });
    return { id: entity.id, legal_name: entity.legalName, country_code: entity.countryCode };
  }

  async createNaturalPerson(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: NaturalPersonInput,
  ): Promise<{ id: string; display_name: string }> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const displayName = this.requiredText(input.displayName, 120, 'displayName');
    const nationality = this.optionalText(input.nationality, 2, 'nationality');
    if (nationality && !/^[A-Z]{2}$/.test(nationality)) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid nationality', 422);
    }
    const maskedBirthDate = this.optionalText(input.maskedBirthDate, 7, 'maskedBirthDate');
    if (maskedBirthDate && !/^(\d{4}-\*\*|\*\*\*\*-\*\*)$/.test(maskedBirthDate)) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Birth date must be masked', 422);
    }
    const externalSubjectRef = this.optionalText(
      input.externalSubjectRef,
      120,
      'externalSubjectRef',
    );
    const now = new Date().toISOString();
    const person: NaturalPerson = {
      id: newUlid(),
      tenantId,
      displayName,
      nationality,
      maskedBirthDate,
      externalSubjectRef,
      createdAt: now,
      updatedAt: now,
    };
    await this.repository.upsertNaturalPerson(person);
    return { id: person.id, display_name: person.displayName };
  }

  async createPersonRelationship(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: RelationshipInput,
  ): Promise<IdentityRelationshipView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    if (!isUlid(input.entityId) || !isUlid(input.personId)) {
      throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Entity or person not found', 404);
    }
    if (
      !(await this.repository.getMerchantEntity(tenantId, input.entityId)) ||
      !(await this.repository.getNaturalPerson(tenantId, input.personId))
    ) {
      throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Entity or person not found', 404);
    }
    const validFrom = this.optionalText(input.validFrom, 10, 'validFrom');
    const validTo = this.optionalText(input.validTo, 10, 'validTo');
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    if ((validFrom && !datePattern.test(validFrom)) || (validTo && !datePattern.test(validTo))) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid relationship date', 422);
    }
    if (validFrom && validTo && validTo < validFrom) {
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Invalid relationship window',
        422,
      );
    }
    const now = new Date().toISOString();
    const relationship = await this.repository.upsertRelationship({
      id: newUlid(),
      tenantId,
      entityId: input.entityId,
      personId: input.personId,
      role: input.role,
      scope: this.optionalText(input.scope, 160, 'scope'),
      validFrom,
      validTo,
      status: 'ACTIVE' as PersonRelationshipStatus,
      createdAt: now,
      updatedAt: now,
    });
    return this.toRelationshipView(relationship);
  }

  async listRelationships(
    tenantId: string,
    actorRole: string,
    entityId?: string,
  ): Promise<IdentityRelationshipView[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const rows = await this.repository.listRelationships(tenantId, entityId);
    return rows.map((row) => this.toRelationshipView(row));
  }

  async openKycCase(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    personId: string,
    reasonCode?: string | null,
  ): Promise<IdentityCaseView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    if (!isUlid(personId) || !(await this.repository.getNaturalPerson(tenantId, personId))) {
      throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Natural person not found', 404);
    }
    const existing = (await this.repository.listVerificationCases(tenantId, 'KYC', personId)).find(
      (item) => item.state === 'PENDING' || item.state === 'NOT_SUBMITTED',
    );
    if (existing) return this.toCaseView(existing);

    const now = new Date().toISOString();
    const caseRecord = await this.repository.createVerificationCase({
      id: newUlid(),
      tenantId,
      type: 'KYC',
      subjectType: 'PERSON',
      subjectId: personId,
      state: 'NOT_SUBMITTED',
      policyVersion: 1,
      evidenceIds: [],
      createdAt: now,
      updatedAt: now,
    });
    await this.repository.appendHistory({
      id: newUlid(),
      tenantId,
      caseId: caseRecord.id,
      action: 'KYC_OPENED',
      fromState: null,
      toState: 'NOT_SUBMITTED',
      actorRef,
      reasonCode: this.optionalText(reasonCode, 200, 'reasonCode'),
      createdAt: now,
    });
    return this.toCaseView(caseRecord);
  }

  /** Submit or supplement natural-person KYC evidence metadata (never bytes). */
  async submitKycCase(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    caseId: string,
    note?: string | null,
  ): Promise<IdentityCaseView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const caseRecord = await this.repository.getVerificationCase(tenantId, caseId);
    if (!caseRecord || caseRecord.type !== 'KYC') {
      throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'KYC case not found', 404);
    }
    if (caseRecord.state !== 'NOT_SUBMITTED' && caseRecord.state !== 'NEEDS_INFO') {
      throw new IdentityDomainError(
        'IDENTITY_STATE_CONFLICT',
        'KYC case is not open for submission',
        422,
      );
    }
    const now = new Date().toISOString();
    const payload = { caseId, state: caseRecord.state, note: note ?? null };
    const digest = sha256Json(payload);
    const object = await this.storage.registerObject({
      tenantId,
      caseId,
      purpose: 'KYC_VERIFICATION',
      sha256: digest,
      sizeBytes: Buffer.byteLength(JSON.stringify(payload), 'utf8'),
      contentType: 'application/json',
    });
    await this.repository.addEvidence({
      id: newUlid(),
      tenantId,
      caseId,
      documentType: 'KYC_SUBMISSION_FORM',
      objectId: object.objectId,
      objectRef: object.objectRef,
      sha256: object.sha256,
      sizeBytes: object.sizeBytes,
      contentType: object.contentType,
      version: object.version,
      policyVersion: object.policyVersion,
      createdAt: now,
    });
    await this.repository.appendHistory({
      id: newUlid(),
      tenantId,
      caseId,
      action: caseRecord.state === 'NEEDS_INFO' ? 'KYC_SUPPLEMENTED' : 'KYC_SUBMITTED',
      fromState: caseRecord.state,
      toState: 'PENDING',
      actorRef,
      reasonCode: this.optionalText(note, 200, 'note'),
      createdAt: now,
    });
    return this.toCaseView(
      await this.repository.updateVerificationCase({
        ...caseRecord,
        state: 'PENDING',
        evidenceIds: [...caseRecord.evidenceIds, object.objectId],
        updatedAt: now,
      }),
    );
  }

  async listCases(
    tenantId: string,
    actorRole: string,
    type?: IdentityCaseType,
  ): Promise<IdentityCaseView[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const rows = await this.repository.listVerificationCases(tenantId, type);
    return rows.map((row) => this.toCaseView(row));
  }

  async listCaseHistory(
    tenantId: string,
    actorRole: string,
    caseId: string,
  ): Promise<MerchantKybHistoryEntry[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const caseRecord = await this.repository.getVerificationCase(tenantId, caseId);
    if (!caseRecord) throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Case not found', 404);
    const history = await this.repository.listHistory(tenantId, caseId);
    return history.map((entry) => ({
      id: entry.id,
      action: entry.action,
      from_state: entry.fromState,
      to_state: entry.toState,
      reason_code: entry.reasonCode,
      actor_ref: entry.actorRef,
      created_at: entry.createdAt,
    }));
  }

  async recordVerificationDecision(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    caseId: string,
    outcome: VerificationDecisionOutcome,
    reasonCode?: string | null,
  ): Promise<IdentityCaseView> {
    if (actorRole !== 'PLATFORM_OWNER' && actorRole !== 'PLATFORM_ADMIN') {
      throw new IdentityDomainError(
        'IDENTITY_FORBIDDEN',
        'Only platform owner/admin may record verification decisions',
        403,
      );
    }
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const reason = this.optionalText(reasonCode, 200, 'reasonCode');
    if ((outcome === 'REJECTED' || outcome === 'NEEDS_INFO') && !reason) {
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Reason code is required for reject / needs-info decisions',
        422,
      );
    }
    const caseRecord = await this.repository.getVerificationCase(tenantId, caseId);
    if (!caseRecord) throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Case not found', 404);

    const nextState = this.resolveDecisionState(caseRecord.type, outcome);
    const allowed =
      caseRecord.type === 'KYB'
        ? isAllowedPlatformKybTransition(
            caseRecord.state as KybReviewState,
            nextState as KybReviewState,
          )
        : isAllowedKycTransition(caseRecord.state as KycState, nextState as KycState);
    if (!allowed) {
      throw new IdentityDomainError(
        'IDENTITY_STATE_CONFLICT',
        'Verification decision is not allowed from the current state',
        422,
      );
    }

    const now = new Date().toISOString();
    await this.repository.addDecision({
      id: newUlid(),
      tenantId,
      caseId,
      outcome,
      reasonCode: reason,
      actorRef,
      policyVersion: 1,
      createdAt: now,
    });
    await this.repository.appendHistory({
      id: newUlid(),
      tenantId,
      caseId,
      action: this.decisionAction(caseRecord.type, outcome),
      fromState: caseRecord.state,
      toState: nextState,
      actorRef,
      reasonCode: reason,
      createdAt: now,
    });
    const updated = await this.repository.updateVerificationCase({
      ...caseRecord,
      state: nextState,
      updatedAt: now,
    });

    // Keep the merchant-facing KYB projection in lockstep with the platform
    // decision. The underlying 0026 enum remains authoritative at runtime;
    // this only synchronizes the in-process source projection.
    if (caseRecord.type === 'KYB') {
      const submission = await this.repository.getKybSubmission(tenantId);
      if (submission && submission.caseId === caseId) {
        await this.repository.saveKybSubmission({
          ...submission,
          reviewState: nextState as KybReviewState,
          updatedAt: now,
        });
      }
    }

    return this.toCaseView(updated);
  }

  /**
   * Platform cross-tenant case index. Callers are authenticated by
   * PlatformGuard + RequirePlatform at the controller boundary; the tenant is
   * always resolved from stored cases, never from a client-supplied value.
   */
  async listPlatformCases(
    type?: IdentityCaseType,
    platformActor?: IdentityPlatformActor,
  ): Promise<PlatformIdentityCaseSummary[]> {
    const rows = await this.repository.listAllVerificationCases(type, platformActor);
    return rows.map((row) => ({
      ...this.toCaseView(row),
      tenant_id: row.tenantId,
      note: 'Platform internal manual review. No third-party KYC/KYB verification is performed.',
    }));
  }

  async listPlatformCaseHistory(
    caseId: string,
    platformActor?: IdentityPlatformActor,
  ): Promise<MerchantKybHistoryEntry[]> {
    const caseRecord = await this.findCaseForPlatform(caseId, platformActor);
    const history = await this.repository.listHistory(caseRecord.tenantId, caseId);
    return history.map((entry) => ({
      id: entry.id,
      action: entry.action,
      from_state: entry.fromState,
      to_state: entry.toState,
      reason_code: entry.reasonCode,
      actor_ref: entry.actorRef,
      created_at: entry.createdAt,
    }));
  }

  async platformReviewDecision(
    actor: { userId: string; role: string },
    caseId: string,
    outcome: VerificationDecisionOutcome,
    reasonCode?: string | null,
  ): Promise<PlatformIdentityCaseSummary> {
    if (!actor.userId?.trim() || !actor.role.startsWith('PLATFORM_')) {
      throw new IdentityDomainError(
        'IDENTITY_FORBIDDEN',
        'Only an authenticated platform actor may perform manual review',
        403,
      );
    }
    const caseRecord = await this.findCaseForPlatform(caseId, actor);
    const updated = await this.recordVerificationDecision(
      caseRecord.tenantId,
      actor.userId,
      'PLATFORM_ADMIN',
      caseId,
      outcome,
      reasonCode,
    );
    return {
      ...updated,
      tenant_id: caseRecord.tenantId,
      note: 'Platform internal manual review decision. No third-party KYC/KYB verification is performed.',
    };
  }

  private async findCaseForPlatform(
    caseId: string,
    platformActor?: IdentityPlatformActor,
  ): Promise<NonNullable<Awaited<ReturnType<IdentityRepositoryPort['getVerificationCaseById']>>>> {
    if (!isUlid(caseId)) throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Case not found', 404);
    const caseRecord = await this.repository.getVerificationCaseById(caseId, platformActor);
    if (!caseRecord) throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Case not found', 404);
    return caseRecord;
  }

  async readIdentityMetadata(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<{
    object_ref: string;
    sha256: string;
    size_bytes: number;
    content_type: string;
    version: number;
  }> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const metadata = await this.storage.readMetadata(tenantId, actorRef, objectId, purpose, caseId);
    return {
      object_ref: metadata.objectRef,
      sha256: metadata.sha256,
      size_bytes: metadata.sizeBytes,
      content_type: metadata.contentType,
      version: metadata.version,
    };
  }

  async requestIdentityExport(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    purpose: IdentityDocumentPurpose,
  ): Promise<{ allowed: false; reason: string }> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    return this.storage.requestExport(tenantId, actorRef, purpose);
  }

  async listAccessAudit(tenantId: string, actorRole: string): Promise<IdentityAccessAuditView[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const rows = await this.storage.listAudit(tenantId);
    return rows.map((row) => ({
      id: row.id,
      actor_ref: row.actorRef,
      action: row.action,
      object_id: row.objectId,
      case_id: row.caseId,
      purpose: row.purpose,
      result: row.result,
      policy_version: row.policyVersion,
      created_at: row.createdAt,
    }));
  }

  /** Merchant subject profile: ENTITY / SOLE_PROPRIETOR / INDIVIDUAL_CREATOR. */
  async upsertSubjectProfile(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: EntityInput,
  ): Promise<MerchantSubjectProfileView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const subjectType = input.subjectType ?? 'ENTITY';
    if (!MERCHANT_SUBJECT_TYPES.includes(subjectType)) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', 'Invalid subject type', 422);
    }
    const normalized = this.normalizeEntityInput(input);
    const now = new Date().toISOString();
    const entity = await this.repository.upsertMerchantEntity({
      id: newUlid(),
      tenantId,
      subjectType,
      ...normalized,
      createdAt: now,
      updatedAt: now,
    });
    return this.toSubjectProfileView(entity);
  }

  async listSubjectProfiles(
    tenantId: string,
    actorRole: string,
  ): Promise<MerchantSubjectProfileView[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    return (await this.repository.listMerchantEntities(tenantId)).map((item) =>
      this.toSubjectProfileView(item),
    );
  }

  /**
   * Appeal is explicit and merchant-initiated: REJECTED -> PENDING only, with a
   * mandatory reason and append-only history. It never grants an approval and
   * is not a Provider re-verification.
   */
  async appealDecision(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    caseId: string,
    reasonCode: string | null | undefined,
  ): Promise<IdentityCaseView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const reason = this.requiredText(reasonCode, 200, 'reasonCode');
    const caseRecord = await this.repository.getVerificationCase(tenantId, caseId);
    if (!caseRecord) throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Case not found', 404);
    if (caseRecord.state !== 'REJECTED') {
      throw new IdentityDomainError(
        'IDENTITY_STATE_CONFLICT',
        'Only a rejected case may be appealed',
        422,
      );
    }
    const now = new Date().toISOString();
    await this.repository.appendHistory({
      id: newUlid(),
      tenantId,
      caseId,
      action: caseRecord.type === 'KYB' ? 'MERCHANT_APPEALED' : 'KYC_APPEALED',
      fromState: caseRecord.state,
      toState: 'PENDING',
      actorRef,
      reasonCode: reason,
      createdAt: now,
    });
    const updated = await this.repository.updateVerificationCase({
      ...caseRecord,
      state: 'PENDING',
      updatedAt: now,
    });
    if (caseRecord.type === 'KYB') {
      const submission = await this.repository.getKybSubmission(tenantId);
      if (submission && submission.caseId === caseId) {
        await this.repository.saveKybSubmission({
          ...submission,
          reviewState: 'PENDING',
          submissionCount: submission.submissionCount + 1,
          lastSubmissionNote: reason,
          updatedAt: now,
        });
      }
    }
    return this.toCaseView(updated);
  }

  /** Review state is explicitly NOT a payment, settlement or payout decision. */
  async getReviewEligibility(
    tenantId: string,
    actorRole: string,
  ): Promise<IdentityPayoutEligibilityView> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const submission = await this.repository.getKybSubmission(tenantId);
    return {
      tenant_id: tenantId,
      identity_review_state: submission?.reviewState ?? 'NOT_SUBMITTED',
      payout_eligibility: 'NOT_DERIVED_FROM_IDENTITY_REVIEW',
      payment_capability: 'UNCHANGED_BY_IDENTITY_REVIEW',
      decision_authority: 'PLATFORM_INTERNAL_REVIEW_ONLY',
      ...INTERNAL_SIMULATION_MARKERS,
      note: 'KYB/KYC review is internal simulation only. It never enables payments, settlement, payout or Provider capability.',
    };
  }

  async registerIdentityObject(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: {
      caseId: string;
      purpose: IdentityDocumentPurpose;
      sha256: string;
      sizeBytes: number;
      contentType: string;
    },
  ): Promise<IdentityObjectLifecycleView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    if (!isUlid(input.caseId)) {
      throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Case not found', 404);
    }
    const caseRecord = await this.repository.getVerificationCase(tenantId, input.caseId);
    if (!caseRecord) throw new IdentityDomainError('IDENTITY_NOT_FOUND', 'Case not found', 404);
    const metadata = await this.storage.registerObject({ tenantId, ...input });
    return this.toObjectLifecycleView(metadata);
  }

  async requestIdentityDelete(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<IdentityObjectLifecycleView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const metadata = await this.storage.requestDelete(
      tenantId,
      actorRef,
      objectId,
      purpose,
      caseId,
    );
    return this.toObjectLifecycleView(metadata);
  }

  async requestIdentityDownload(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    objectId: string,
    purpose: IdentityDocumentPurpose,
    caseId: string,
  ): Promise<{ object_id: string; delivery_mode: 'NOT_SUPPORTED_IN_SOURCE_IMPL'; reason: string }> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    return this.storage.requestDownload(tenantId, actorRef, objectId, purpose, caseId);
  }

  private toSubjectProfileView(
    entity: Awaited<ReturnType<IdentityRepositoryPort['listMerchantEntities']>>[number],
  ): MerchantSubjectProfileView {
    return {
      id: entity.id,
      tenant_id: entity.tenantId,
      subject_type: entity.subjectType ?? 'ENTITY',
      legal_name: entity.legalName,
      country_code: entity.countryCode,
      ...INTERNAL_SIMULATION_MARKERS,
    };
  }

  private toObjectLifecycleView(metadata: IdentityObjectMetadata): IdentityObjectLifecycleView {
    return {
      object_id: metadata.objectId,
      case_id: metadata.caseId,
      purpose: metadata.purpose,
      object_ref: metadata.objectRef,
      sha256: metadata.sha256,
      size_bytes: metadata.sizeBytes,
      content_type: metadata.contentType,
      version: metadata.version,
      status: metadata.status,
      updated_at: metadata.updatedAt,
    };
  }

  private async toKybStatus(
    tenantId: string,
    submission: Awaited<ReturnType<IdentityRepositoryPort['getKybSubmission']>>,
  ): Promise<MerchantKybStatusView> {
    const reviewState: KybReviewState = submission?.reviewState ?? 'NOT_SUBMITTED';
    const displayState = displayKybState({
      reviewState,
      submissionCount: submission?.submissionCount ?? 0,
      hasSubmission: Boolean(submission),
    });
    const decisions = submission
      ? await this.repository.listDecisions(tenantId, submission.caseId)
      : [];
    const lastRejection = decisions.find(
      (item) => item.outcome === 'REJECTED' || item.outcome === 'NEEDS_INFO',
    );
    return {
      tenant_id: tenantId,
      review_state: reviewState,
      display_state: displayState,
      submission_count: submission?.submissionCount ?? 0,
      last_submitted_at: submission?.lastSubmittedAt ?? null,
      last_submission_note: submission?.lastSubmissionNote ?? null,
      last_rejection_reason: lastRejection?.reasonCode ?? null,
      review_case_id: submission?.caseId ?? null,
      storage_mode: 'NON_PERSISTENT_MOCK',
      platform_decision_authority: 'PLATFORM_ONLY',
      ...INTERNAL_SIMULATION_MARKERS,
      note: 'Internal simulation KYB submission only. State is non-persistent; no third-party verification is performed; platform decision authority and tenant operational status are unchanged.',
    };
  }

  private toRelationshipView(
    row: Awaited<ReturnType<IdentityRepositoryPort['listRelationships']>>[number],
  ): IdentityRelationshipView {
    return {
      id: row.id,
      entity_id: row.entityId,
      person_id: row.personId,
      role: row.role,
      scope: row.scope,
      valid_from: row.validFrom,
      valid_to: row.validTo,
      status: row.status,
    };
  }

  private toCaseView(
    row: Awaited<ReturnType<IdentityRepositoryPort['listVerificationCases']>>[number],
  ): IdentityCaseView {
    return {
      id: row.id,
      type: row.type,
      subject_type: row.subjectType,
      subject_id: row.subjectId,
      state: row.state,
      evidence_count: row.evidenceIds.length,
      policy_version: row.policyVersion,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      ...INTERNAL_SIMULATION_MARKERS,
    };
  }

  private resolveDecisionState(
    type: IdentityCaseType,
    outcome: VerificationDecisionOutcome,
  ): string {
    if (type === 'KYB') {
      if (outcome === 'APPROVED' || outcome === 'REJECTED' || outcome === 'NEEDS_INFO')
        return outcome;
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Invalid KYB decision outcome',
        422,
      );
    }
    const map: Partial<Record<VerificationDecisionOutcome, KycState>> = {
      NEEDS_INFO: 'NEEDS_INFO',
      VERIFIED: 'VERIFIED',
      REJECTED: 'REJECTED',
      WITHDRAWN: 'WITHDRAWN',
    };
    const state = map[outcome];
    if (!state)
      throw new IdentityDomainError(
        'IDENTITY_EVIDENCE_INVALID',
        'Invalid KYC decision outcome',
        422,
      );
    return state;
  }

  private decisionAction(
    type: IdentityCaseType,
    outcome: VerificationDecisionOutcome,
  ): ReviewAction {
    if (type === 'KYB') {
      if (outcome === 'APPROVED') return 'PLATFORM_APPROVED';
      if (outcome === 'REJECTED') return 'PLATFORM_REJECTED';
      return 'PLATFORM_NEEDS_INFO';
    }
    if (outcome === 'VERIFIED') return 'KYC_VERIFIED';
    if (outcome === 'REJECTED') return 'KYC_REJECTED';
    if (outcome === 'WITHDRAWN') return 'KYC_WITHDRAWN';
    return 'KYC_NEEDS_INFO';
  }

  private normalizeEntityInput(input: EntityInput): NormalizedEntityInput {
    return {
      legalName: this.requiredText(input.legalName, 160, 'legalName'),
      registrationNumber: this.optionalText(input.registrationNumber, 64, 'registrationNumber'),
      countryCode: this.requiredText(input.countryCode, 2, 'countryCode').toUpperCase(),
      registeredAddress: this.requiredText(input.registeredAddress, 300, 'registeredAddress'),
      contactEmail: this.optionalText(input.contactEmail, 254, 'contactEmail'),
    };
  }

  private requiredText(value: string | null | undefined, max: number, field: string): string {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text.length > max) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', `${field} is invalid`, 422);
    }
    return text;
  }

  private optionalText(
    value: string | null | undefined,
    max: number,
    field: string,
  ): string | null {
    if (value === null || value === undefined) return null;
    const text = value.trim();
    if (!text) return null;
    if (text.length > max) {
      throw new IdentityDomainError('IDENTITY_EVIDENCE_INVALID', `${field} is too long`, 422);
    }
    return text;
  }

  private assertMerchantOwner(role: string): void {
    if (role !== 'MERCHANT_OWNER') {
      throw new IdentityDomainError(
        'IDENTITY_FORBIDDEN',
        'Only MERCHANT_OWNER may access merchant identity APIs',
        403,
      );
    }
  }

  private assertPrincipal(actorRef: string): void {
    if (!actorRef || !actorRef.trim()) {
      throw new IdentityDomainError('IDENTITY_ACCESS_DENIED', 'Actor reference is required', 403);
    }
  }

  private assertTenant(tenantId: string): void {
    if (!isUlid(tenantId)) {
      throw new IdentityDomainError('IDENTITY_ACCESS_DENIED', 'Invalid tenant context', 403);
    }
  }
}
