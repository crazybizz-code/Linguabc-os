/**
 * The phone number people sign in with. It is stored as "+" and digits
 * (app.normalize_phone in the database does the same) and compared exactly, so
 * a number with a digit missing must be stopped when the account is made.
 */
const digits = (v: string) => v.replace(/\D/g, "");

/** The full number, or null when it can't be one. "90 123 45 67" is taken as an Uzbek number. */
export function fullPhone(typed: string): string | null {
  const d = digits(typed);
  const n = d.length === 9 && !typed.trim().startsWith("+") ? `998${d}` : d;
  if (n.startsWith("998")) return n.length === 12 ? `+${n}` : null;
  return /^[1-9]\d{9,14}$/.test(n) ? `+${n}` : null;
}

/**
 * The forms under which this number may have been stored, exactly as typed
 * first: accounts made before fullPhone() can hold a short number and must
 * still get in.
 */
export function storedForms(typed: string): string[] {
  const d = digits(typed);
  return d ? [...new Set([`+${d}`, fullPhone(typed) ?? `+${d}`])] : [];
}
