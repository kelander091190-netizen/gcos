/**
 * Work package D — shared fact-mode vocabulary for observation views.
 *
 * These labels are deliberately narrow: a simulated record is never presented
 * as a confirmed money movement, and an observation is never presented as a
 * settled entry. No spendable-funds terminology appears here.
 */
export type FactMode = 'SIMULATED_MOCK_ONLY' | 'OBSERVATION_ONLY' | 'UNVERIFIED';

export const FACT_MODE_ORDER: readonly FactMode[] = Object.freeze([
  'SIMULATED_MOCK_ONLY',
  'OBSERVATION_ONLY',
  'UNVERIFIED',
]);

export const FACT_MODE_LABEL: Readonly<Record<FactMode, string>> = Object.freeze({
  SIMULATED_MOCK_ONLY: '仅模拟数据（不代表任何已发生的账务事实）',
  OBSERVATION_ONLY: '仅观察事实（不构成入账依据）',
  UNVERIFIED: '未核验（不可作为事实依据）',
});

export function factModeLabel(mode: string | null | undefined): string {
  if (mode === 'SIMULATED_MOCK_ONLY' || mode === 'OBSERVATION_ONLY' || mode === 'UNVERIFIED') {
    return FACT_MODE_LABEL[mode];
  }
  return FACT_MODE_LABEL.UNVERIFIED;
}
