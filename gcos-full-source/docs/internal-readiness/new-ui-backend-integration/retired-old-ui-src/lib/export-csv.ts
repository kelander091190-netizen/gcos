/**
 * Client-side CSV export. Pure presentation utility migrated from the
 * reference UI's export.ts (UTF-8 BOM for spreadsheet compatibility).
 * It only serializes the data array a page already holds; no business rules,
 * no data access, no tenant decisions.
 */

function cell(value: unknown): string {
  const s = value == null ? '' : String(value);
  // Escape quotes, commas and newlines; neutralize formula injection.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Pure serializer: rows -> UTF-8 BOM-prefixed CSV text. Exported so escaping
 * can be unit-tested without a DOM; `exportCSV` below delegates to it and its
 * runtime behaviour is unchanged.
 */
export function toCSV<T>(rows: T[], columns?: { key: string; label?: string }[]): string {
  if (!rows.length) return '';
  const keys = columns?.map((c) => c.key) ?? Object.keys(rows[0] as object);
  const header = columns?.map((c) => cell(c.label ?? c.key)) ?? keys.map((k) => cell(k));
  const lines = [header.join(',')];
  for (const row of rows) {
    const record = row as Record<string, unknown>;
    lines.push(keys.map((k) => cell(record[k])).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportCSV<T>(
  filename: string,
  rows: T[],
  columns?: { key: string; label?: string }[],
): void {
  if (!rows.length) return;
  const blob = new Blob([toCSV(rows, columns)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
