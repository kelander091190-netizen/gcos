import { Injectable } from '@nestjs/common';
import { FileScannerPort, ScannerResult } from './scanner.port';

/** Standard EICAR antivirus test string (harmless test pattern, not malware). */
export const EICAR_TEST_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/**
 * Deterministic local Mock scanner for internal E2E / environments without
 * ClamAV. Detects the EICAR test pattern and reports infected; everything else
 * clean. NOT a real antivirus — real connectivity is BLOCKED_EXTERNAL unless
 * ClamAV mode is configured and reachable.
 */
@Injectable()
export class MockFileScanner implements FileScannerPort {
  readonly name = 'mock-scanner-1';
  async scan(bytes: Buffer): Promise<ScannerResult> {
    const text = bytes.toString('latin1');
    if (text.includes(EICAR_TEST_SIGNATURE) || text.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')) {
      return { verdict: 'infected', signature: 'Mock.Eicar-Test-Signature', raw: 'MOCK: Eicar-Test-Signature FOUND' };
    }
    return { verdict: 'clean', raw: 'MOCK: OK' };
  }
}
