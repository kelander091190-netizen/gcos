import { Injectable } from '@nestjs/common';
import { scanBuffer } from '@gcos/scan-core';
import { FileScannerPort, ScannerResult } from './scanner.port';

/**
 * ClamAV adapter (clamd INSTREAM over TCP via @gcos/scan-core).
 * Any connection/protocol anomaly maps to verdict 'error' (fail-closed);
 * callers must never treat 'error' as clean.
 */
@Injectable()
export class ClamAvFileScanner implements FileScannerPort {
  readonly name = 'clamav';
  async scan(bytes: Buffer): Promise<ScannerResult> {
    const out = await scanBuffer(bytes);
    return { verdict: out.verdict, signature: out.signature, raw: out.raw };
  }
}
