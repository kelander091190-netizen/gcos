export interface ReconciliationCaseInput {
  readonly tenantId: string | null;
  readonly sourceEventId: string | null;
  readonly expectedMinor: bigint;
  readonly actualMinor: bigint;
  readonly currency: string;
  readonly reasonCode: string;
  readonly evidenceRefs: readonly string[];
}

export interface ReconciliationPort {
  openCase(input: ReconciliationCaseInput): Promise<string>;
}
