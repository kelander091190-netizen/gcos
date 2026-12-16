import { describe, expect, it } from 'vitest';
import { EICAR_TEST_SIGNATURE, MockFileScanner } from './scanner/mock-scanner';
import { createFileScanner } from './file-scan.worker';

describe('MockFileScanner', () => {
  const s = new MockFileScanner();
  it('clean payload -> clean', async () => expect((await s.scan(Buffer.from('hello'))).verdict).toBe('clean'));
  it('EICAR -> infected with signature', async () => {
    const r = await s.scan(Buffer.from(EICAR_TEST_SIGNATURE));
    expect(r.verdict).toBe('infected');
    expect(r.signature).toContain('Eicar');
  });
  it('nested EICAR marker in larger payload still infected', async () => {
    const r = await s.scan(Buffer.concat([Buffer.from('xx'), Buffer.from(EICAR_TEST_SIGNATURE), Buffer.from('yy')]));
    expect(r.verdict).toBe('infected');
  });
  it('scanner name is explicit mock', () => expect(s.name).toContain('mock'));
  it('factory defaults to mock, clamav only when explicit', () => {
    expect(createFileScanner({} as NodeJS.ProcessEnv).name).toBe('mock-scanner-1');
    expect(createFileScanner({ FILE_SCANNER_MODE: 'clamav' } as NodeJS.ProcessEnv).name).toBe('clamav');
  });
});
