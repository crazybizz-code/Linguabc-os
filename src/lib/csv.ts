/**
 * One cell of a CSV for Excel set to Russian or Uzbek (semicolon lists).
 * Text starting with = + - @ would run as a formula (phones start with +):
 * a leading tab keeps it text. A lone carriage return would start a new row.
 */
export function csvCell(v: string | number | null): string {
  if (typeof v === "number") return String(v);
  const s = (v ?? "").replace(/\r\n?/g, "\n").replace(/^\s*[=+\-@]/, "\t$&");
  return /[";\n\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
