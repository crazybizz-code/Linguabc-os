/**
 * Payme checkout link (GET method): base64 of "m=<cashier>;ac.invoice_id=<id>;a=<tiyin>;l=<lang>;c=<return url>".
 * The account field must be named invoice_id in the centre's Payme cashier settings.
 */
export const PAYME_CHECKOUT = { live: "https://checkout.paycom.uz", test: "https://test.paycom.uz" } as const;

export function paymeCheckoutUrl(o: { merchantId: string; invoiceId: string; amountUzs: number; testMode: boolean; lang: string; returnUrl: string }) {
  const lang = o.lang === "ru" ? "ru" : o.lang === "en" ? "en" : "uz";
  const params = [`m=${o.merchantId}`, `ac.invoice_id=${o.invoiceId}`, `a=${Math.round(o.amountUzs) * 100}`, `l=${lang}`, `c=${o.returnUrl}`].join(";");
  return `${o.testMode ? PAYME_CHECKOUT.test : PAYME_CHECKOUT.live}/${Buffer.from(params, "utf8").toString("base64")}`;
}

/** Payme authenticates with HTTP Basic, login "Paycom", password = the cashier key. */
export function paymeAuthMatches(header: string | null, key: string): boolean {
  if (!header?.startsWith("Basic ")) return false;
  let decoded: string;
  try {
    decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
  } catch {
    return false;
  }
  const expected = `Paycom:${key}`;
  if (decoded.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= decoded.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
