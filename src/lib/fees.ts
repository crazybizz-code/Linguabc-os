/**
 * Reading the fee fields of an enrolment form. The dialog's preview and the
 * server action both use these, so the amount shown is the amount charged.
 */

/** Empty means "use the course fee" (null). "0" is a real fee of 0 (a scholarship). Spaces, commas and dots in groups of three ("450.000") are thousands separators. */
export function parseFee(raw: string): number | null | "invalid" {
  let s = raw.trim().replace(/[\s,]/g, "");
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (s === "") return null;
  return /^\d+$/.test(s) ? Number(s) : "invalid";
}

/** 0 to 100, up to two decimals; "12,5" is read as 12.5. Empty means 0. */
export function parseDiscount(raw: string): number | "invalid" {
  const s = raw.trim().replace(",", ".");
  if (s === "") return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return "invalid";
  const n = Number(s);
  return n <= 100 ? n : "invalid";
}

/** Day of the month the fee is due, 1 to 28. */
export function parseDueDay(raw: string): number | "invalid" {
  const s = raw.trim();
  return /^\d{1,2}$/.test(s) && Number(s) >= 1 && Number(s) <= 28 ? Number(s) : "invalid";
}

/**
 * The monthly invoice amount, rounded like app.issue_invoice (exact numeric,
 * half up). Whole-number maths in hundredths of a percent: with floats,
 * 25,000 at 16.15% came out 20,962 here and 20,963 in the database.
 */
export function monthlyAmount(fee: number, discount: number): number {
  const keep = 10000 - Math.round(discount * 100); // hundredths of a percent
  return Math.floor((2 * fee * keep + 10000) / 20000);
}
