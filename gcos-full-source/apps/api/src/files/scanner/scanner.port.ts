/** File scanner adapter port (ClamAV / Mock). Verdicts are closed: clean|infected|error. */
export type ScannerVerdict = 'clean' | 'infected' | 'error';
export interface ScannerResult {
  readonly verdict: ScannerVerdict;
  readonly signature?: string;
  readonly raw?: string;
}
export interface FileScannerPort {
  readonly name: string;
  scan(bytes: Buffer): Promise<ScannerResult>;
}
