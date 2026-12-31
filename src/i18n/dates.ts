/**
 * Dates written in the browser. Chrome carries no Uzbek month names, so
 * toLocaleString("uz-Latn-UZ") gives "M12 31" there and "31-dek" on the server
 * (and React then finds the two different). Uzbek is put together here, exactly
 * as the server writes it; other languages go to the browser as before.
 */
const UZ = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
const SHORT = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];

export function localDate(at: string | Date, locale: string, o: { day?: boolean; month: "short" | "long"; year?: boolean; time?: boolean; timeZone?: string }): string {
  const d = new Date(at), timeZone = o.timeZone ?? "Asia/Tashkent";
  if (!locale.startsWith("uz")) {
    return d.toLocaleString(locale, { timeZone, month: o.month, ...(o.day && { day: "numeric" }), ...(o.year && { year: "numeric" }), ...(o.time && { hour: "2-digit", minute: "2-digit" }) });
  }
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  const month = (o.month === "short" ? SHORT : UZ)[Number(p.month) - 1];
  return [o.day ? `${Number(p.day)}-${month}` : month, o.year && p.year, o.time && `${p.hour}:${p.minute}`].filter(Boolean).join(", ");
}
