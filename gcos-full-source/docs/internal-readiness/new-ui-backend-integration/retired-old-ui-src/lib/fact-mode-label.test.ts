import { describe, expect, it } from 'vitest';
import { FACT_MODE_LABEL, FACT_MODE_ORDER, factModeLabel } from './fact-mode-label';

describe('fact-mode-label', () => {
  it('exposes exactly the three narrow fact modes', () => {
    expect([...FACT_MODE_ORDER]).toEqual(['SIMULATED_MOCK_ONLY', 'OBSERVATION_ONLY', 'UNVERIFIED']);
    expect(Object.keys(FACT_MODE_LABEL)).toEqual([...FACT_MODE_ORDER]);
  });

  it('falls back to unverified for any unknown label', () => {
    expect(factModeLabel('SIMULATED_MOCK_ONLY')).toBe(FACT_MODE_LABEL.SIMULATED_MOCK_ONLY);
    expect(factModeLabel(undefined)).toBe(FACT_MODE_LABEL.UNVERIFIED);
    expect(factModeLabel('CONFIRMED')).toBe(FACT_MODE_LABEL.UNVERIFIED);
  });
});
