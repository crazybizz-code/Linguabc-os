// Texts for the parent Telegram bot, in Uzbek (default) and Russian. Pure
// functions (no imports with "@/" or "server-only") so `npm run test:ts` can
// load this file directly. Messages use Telegram's HTML parse mode: every
// value from the database goes through esc(). The language is the parent's
// choice, stored on their Telegram link (migration 0072).

import { paymeCheckoutUrl } from "../payments/payme.ts";

export type Json = Record<string, unknown>;
export type Lang = "uz" | "ru";
export const DEFAULT_TZ = "Asia/Tashkent";
export const isLang = (v: unknown): v is Lang => v === "uz" || v === "ru";

export function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 1250000 -> "1 250 000 so‘m" / "1 250 000 сум". Whole UZS only. */
export function som(n: unknown, lang: Lang = "uz"): string {
  const v = Math.round(Number(n ?? 0));
  const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${v < 0 ? "−" : ""}${s} ${lang === "ru" ? "сум" : "so‘m"}`;
}

const MONTHS: Record<Lang, string[]> = {
  uz: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
  // "3 декабря": genitive after a day number
  ru: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"],
};
// "декабрь 2026": nominative for a billing month
const RU_MONTHS_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const WEEKDAYS: Record<Lang, string[]> = {
  uz: ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"],
  ru: ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"],
};

function parts(iso: unknown, tz: string) {
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return null;
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz || DEFAULT_TZ, year: "numeric", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { y: get("year"), m: Number(get("month")), d: Number(get("day")), hh: get("hour"), mm: get("minute"), wd };
}

const dm = (d: number, m: number, lang: Lang) => (lang === "ru" ? `${d} ${MONTHS.ru[m - 1]}` : `${d}-${MONTHS.uz[m - 1]}`);

/** "3-dekabr" / "3 декабря" (a plain date like "2026-12-03" is not shifted by time zone). */
export function day(v: unknown, tz = DEFAULT_TZ, lang: Lang = "uz"): string {
  const s = String(v ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [, m, d] = s.split("-").map(Number);
    return dm(d, m, lang);
  }
  const p = parts(s, tz);
  return p ? dm(p.d, p.m, lang) : "—";
}

/** "Seshanba, 3-dekabr, 14:00" / "Вторник, 3 декабря, 14:00" in the centre's time zone. */
export function when(v: unknown, tz = DEFAULT_TZ, lang: Lang = "uz"): string {
  const p = parts(v, tz);
  return p ? `${WEEKDAYS[lang][p.wd]}, ${dm(p.d, p.m, lang)}, ${p.hh}:${p.mm}` : "—";
}

export function time(v: unknown, tz = DEFAULT_TZ): string {
  const p = parts(v, tz);
  return p ? `${p.hh}:${p.mm}` : "—";
}

export function month(period: unknown, lang: Lang = "uz"): string {
  const s = String(period ?? "");
  const m = /^(\d{4})-(\d{2})/.exec(s);
  if (!m) return "—";
  return `${(lang === "ru" ? RU_MONTHS_NOM : MONTHS.uz)[Number(m[2]) - 1]} ${m[1]}`;
}

/** Fixed words of the bot. Keys are English; each entry is [Uzbek, Russian]. */
const W = {
  noGroup: ["Hozircha guruhga yozilmagan.", "Пока не записан(а) в группу."],
  inCentreSince: ["📆 Markazda: {d}dan", "📆 В центре с {d}"],
  mentor: ["Mentor", "Ментор"],
  weekly: ["Haftalik jadval", "Расписание на неделю"],
  noLessons: ["Keyingi 14 kunda dars yo‘q.", "В ближайшие 14 дней уроков нет."],
  nextLessons: ["Yaqin darslar", "Ближайшие уроки"],
  cancelledMark: ["bekor qilindi", "отменён"],
  attendance90: ["Davomat (90 kun)", "Посещаемость (90 дней)"],
  counts: ["Keldi: {p} · Kechikdi: {l} · Kelmadi: {a} · Sababli: {e}", "Был(а): {p} · Опоздал(а): {l} · Не был(а): {a} · Уважит. причина: {e}"],
  recentLessons: ["Oxirgi darslar", "Последние уроки"],
  noAttendance: ["Hali davomat belgilanmagan.", "Посещаемость пока не отмечалась."],
  toPay: ["To‘lanishi kerak", "К оплате"],
  overdue: ["Muddati o‘tgan", "Просрочено"],
  nextDue: ["Keyingi muddat", "Следующий срок"],
  paymePending: ["Payme orqali to‘lov boshlangan", "Оплата через Payme начата"],
  payWithPayme: ["Payme orqali to‘lash", "Оплатить через Payme"],
  openInvoices: ["Ochiq hisoblar", "Открытые счета"],
  due: ["muddat", "срок"],
  recentPayments: ["Oxirgi to‘lovlar", "Последние оплаты"],
  refunded: ["qaytarildi", "возврат"],
  receipt: ["chek", "чек"],
  noPayments: ["Hali to‘lov qayd etilmagan.", "Оплат пока нет."],
  payFooterPayme: ["Payme orqali yoki markazda to‘lashingiz mumkin. To‘lov bir necha daqiqada shu yerda ko‘rinadi.", "Можно оплатить через Payme или в центре. Оплата появится здесь через несколько минут."],
  payFooterCentre: ["To‘lov markazda qabul qilinadi.", "Оплата принимается в центре."],
  noHomework: ["Oxirgi 30 kunda uy vazifasi yo‘q.", "За последние 30 дней домашних заданий нет."],
  homework: ["Uy vazifalari", "Домашние задания"],
  notHandedIn: ["⚠️ topshirilmadi", "⚠️ не сдано"],
  results: ["Natijalar", "Результаты"],
  hwAvg: ["Uy vazifalari o‘rtacha bali (30 kun)", "Средний балл за домашние задания (30 дней)"],
  hwDone: ["Bajarilgan vazifalar (30 kun)", "Выполнено заданий (30 дней)"],
  mocks: ["Mock imtihonlar", "Пробные экзамены (mock)"],
  absentMock: ["qatnashmadi", "не участвовал(а)"],
  overall: ["umumiy", "общий"],
  noMocks: ["E’lon qilingan mock natijasi hali yo‘q.", "Опубликованных результатов mock пока нет."],
  noPhone: ["Telefon kiritilmagan", "Телефон не указан"],
  callCentre: ["Savollar bo‘yicha markazga qo‘ng‘iroq qiling.", "По вопросам звоните в центр."],
  yourChild: ["Farzandingiz", "Ваш ребёнок"],
} satisfies Record<string, [string, string]>;
type WKey = keyof typeof W;
const w = (k: WKey, lang: Lang, vars: Record<string, string> = {}) =>
  W[k][lang === "ru" ? 1 : 0].replace(/\{(\w+)\}/g, (_, v: string) => vars[v] ?? "");

const ATTENDANCE = {
  uz: { present: "✅ keldi", late: "⏰ kechikdi", absent: "❌ kelmadi", excused: "📝 sababli" },
  ru: { present: "✅ был(а)", late: "⏰ опоздал(а)", absent: "❌ не был(а)", excused: "📝 уважит. причина" },
};
const PAY_STATUS = {
  uz: { pending: "to‘lanmagan", partial: "qisman to‘langan", overdue: "muddati o‘tgan", paid: "to‘langan" },
  ru: { pending: "не оплачен", partial: "оплачен частично", overdue: "просрочен", paid: "оплачен" },
};
const HW_STATUS = {
  uz: { not_started: "boshlanmagan", in_progress: "bajarilmoqda", submitted: "topshirildi", reviewed: "tekshirildi" },
  ru: { not_started: "не начато", in_progress: "выполняется", submitted: "сдано", reviewed: "проверено" },
};
const SKILLS = {
  uz: { reading: "Reading", listening: "Listening", writing: "Writing", speaking: "Speaking", vocabulary: "Lug‘at", grammar: "Grammatika" },
  ru: { reading: "Reading", listening: "Listening", writing: "Writing", speaking: "Speaking", vocabulary: "Лексика", grammar: "Грамматика" },
};
const METHODS = {
  uz: { cash: "naqd", card: "karta", bank_transfer: "bank o‘tkazmasi", click: "Click", payme: "Payme", uzum: "Uzum" },
  ru: { cash: "наличные", card: "карта", bank_transfer: "банковский перевод", click: "Click", payme: "Payme", uzum: "Uzum" },
};

export type Section = "prof" | "sch" | "att" | "pay" | "hw" | "res" | "grp" | "con";
const MENU_LABELS: Record<Section, [string, string]> = {
  prof: ["👨‍🎓 Farzandim", "👨‍🎓 Мой ребёнок"],
  sch: ["📅 Dars jadvali", "📅 Расписание"],
  att: ["✅ Davomat", "✅ Посещаемость"],
  pay: ["💳 To‘lovlar", "💳 Оплаты"],
  hw: ["📚 Uy vazifalari", "📚 Домашние задания"],
  res: ["📊 Natijalar", "📊 Результаты"],
  grp: ["👨‍🏫 Guruh va mentor", "👨‍🏫 Группа и ментор"],
  con: ["☎️ Markaz bilan aloqa", "☎️ Связаться с центром"],
};
const MENU_ORDER: Section[] = ["prof", "sch", "att", "pay", "hw", "res", "grp", "con"];
export function menu(lang: Lang = "uz"): { key: Section; label: string }[] {
  return MENU_ORDER.map((key) => ({ key, label: MENU_LABELS[key][lang === "ru" ? 1 : 0] }));
}
/** Uzbek menu, kept for callers that do not pass a language. */
export const MENU = menu("uz");

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const isoWeekday = (n: unknown, lang: Lang) => {
  const i = Number(n);   // group_schedule_slots.weekday: 1 = Monday ... 7 = Sunday
  return i >= 1 && i <= 7 ? WEEKDAYS[lang][i % 7] : "—";
};

/** opts.botName: where Payme sends the parent back after paying. */
export function renderSection(section: Section, child: string, d: Json, opts: { botName?: string; lang?: Lang } = {}): string {
  const lang = opts.lang ?? "uz";
  const tz = String(d.timezone ?? DEFAULT_TZ);
  const head = `<b>${esc(child)}</b>\n`;
  const D = (v: unknown) => day(v, tz, lang);
  switch (section) {
    case "prof": {
      const groups = list<Json>(d.groups);
      return head + [
        `🏫 ${esc(d.center)}`,
        groups.length ? groups.map((g) => `👥 ${esc(g.group)} — ${esc(g.course)}${g.level ? ` (${esc(g.level)})` : ""}`).join("\n") : w("noGroup", lang),
        d.joined_on ? w("inCentreSince", lang, { d: day(d.joined_on, tz, lang) }) : "",
      ].filter(Boolean).join("\n");
    }
    case "grp": {
      const groups = list<Json>(d.groups);
      if (!groups.length) return head + w("noGroup", lang);
      return head + groups.map((g) => {
        const slots = list<Json>(g.slots).map((s) => `   • ${isoWeekday(s.weekday, lang)} ${esc(s.start)}–${esc(s.end)}${s.room ? `, ${esc(s.room)}` : ""}`);
        return [`👥 <b>${esc(g.group)}</b>`, `👨‍🏫 ${w("mentor", lang)}: ${esc(g.mentor ?? "—")}`, slots.length ? `🗓 ${w("weekly", lang)}:\n${slots.join("\n")}` : ""].filter(Boolean).join("\n");
      }).join("\n\n");
    }
    case "sch": {
      const lessons = list<Json>(d.lessons);
      if (!lessons.length) return head + w("noLessons", lang);
      return head + `📅 <b>${w("nextLessons", lang)}</b>\n` + lessons.slice(0, 12).map((l) =>
        `${l.cancelled ? "🚫 <s>" : "• "}${when(l.starts_at, tz, lang)}–${time(l.ends_at, tz)} · ${esc(l.group)}${l.room ? ` · ${esc(l.room)}` : ""}${l.cancelled ? `</s> (${w("cancelledMark", lang)})` : ""}`).join("\n");
    }
    case "att": {
      const recent = list<Json>(d.recent);
      const c = (d.counts_90d ?? {}) as Json;
      const rate = d.rate_90d == null ? "—" : `${esc(d.rate_90d)}%`;
      const A: Record<string, string> = ATTENDANCE[lang];
      return head + [
        `✅ <b>${w("attendance90", lang)}: ${rate}</b>`,
        w("counts", lang, { p: esc(c.present ?? 0), l: esc(c.late ?? 0), a: esc(c.absent ?? 0), e: esc(c.excused ?? 0) }),
        recent.length ? `\n${w("recentLessons", lang)}:\n` + recent.map((r) => `• ${D(r.at)} · ${esc(r.group)} — ${A[String(r.status)] ?? esc(r.status)}`).join("\n") : w("noAttendance", lang),
      ].join("\n");
    }
    case "pay": {
      const open = list<Json>(d.open);
      const recent = list<Json>(d.recent);
      const PS: Record<string, string> = PAY_STATUS[lang];
      const M: Record<string, string> = METHODS[lang];
      const lines = [`💳 <b>${w("toPay", lang)}: ${som(d.due_total, lang)}</b>`];
      if (Number(d.overdue_total ?? 0) > 0) lines.push(`⚠️ ${w("overdue", lang)}: ${som(d.overdue_total, lang)}`);
      if (d.next_due) lines.push(`📆 ${w("nextDue", lang)}: ${D(d.next_due)}`);
      const payme = d.payme && typeof d.payme === "object" ? (d.payme as Json) : null;
      const payLink = (i: Json) => {
        if (!payme || !i.id || Number(i.balance ?? 0) <= 0) return "";
        if (i.pay_pending) return `\n   ⏳ ${w("paymePending", lang)}`;
        const url = paymeCheckoutUrl({
          merchantId: String(payme.merchant_id), invoiceId: String(i.id), amountUzs: Number(i.balance),
          testMode: Boolean(payme.test_mode), lang, returnUrl: opts.botName ? `https://t.me/${opts.botName}` : "https://t.me",
        });
        return `\n   👉 <a href="${esc(url)}">${w("payWithPayme", lang)}</a>`;
      };
      if (open.length) lines.push(`\n${w("openInvoices", lang)}:\n` + open.map((i) => `• ${invoiceLabel(i, lang)}: ${som(i.balance, lang)} (${PS[String(i.status)] ?? esc(i.status)}, ${w("due", lang)} ${D(i.due)})${payLink(i)}`).join("\n"));
      lines.push(recent.length ? `\n${w("recentPayments", lang)}:\n` + recent.map((p) => `• ${D(p.at)}: ${p.kind === "refund" ? `${w("refunded", lang)} ` : ""}${som(p.amount, lang)} — ${M[String(p.method)] ?? esc(p.method)}, ${w("receipt", lang)} ${esc(p.receipt)}`).join("\n") : `\n${w("noPayments", lang)}`);
      lines.push(payme && open.length ? `\n<i>${w("payFooterPayme", lang)}</i>` : `\n<i>${w("payFooterCentre", lang)}</i>`);
      return head + lines.join("\n");
    }
    case "hw": {
      const items = list<Json>(d.items);
      if (!items.length) return head + w("noHomework", lang);
      const HS: Record<string, string> = HW_STATUS[lang];
      const SK: Record<string, string> = SKILLS[lang];
      return head + `📚 <b>${w("homework", lang)}</b>\n` + items.map((h) => {
        const st = h.late ? w("notHandedIn", lang) : HS[String(h.status)] ?? esc(h.status);
        return `• ${esc(h.title)} (${SK[String(h.skill)] ?? esc(h.skill)}) — ${w("due", lang)} ${when(h.due, tz, lang)} — ${st}${h.score != null ? `, ${esc(h.score)}%` : ""}`;
      }).join("\n");
    }
    case "res": {
      const mocks = list<Json>(d.mocks);
      const done = (d.homework_done_30d ?? {}) as Json;
      const lines = [`📊 <b>${w("results", lang)}</b>`];
      if (d.homework_avg_30d != null) lines.push(`${w("hwAvg", lang)}: ${esc(d.homework_avg_30d)}%`);
      if (Number(done.set ?? 0) > 0) lines.push(`${w("hwDone", lang)}: ${esc(done.done)} / ${esc(done.set)}`);
      lines.push(mocks.length ? `\n${w("mocks", lang)}:\n` + mocks.map((m) =>
        m.status === "absent" ? `• ${esc(m.name)} (${D(m.at)}): ${w("absentMock", lang)}`
          : `• ${esc(m.name)} (${D(m.at)}): ${w("overall", lang)} <b>${esc(m.overall ?? "—")}</b> — R ${esc(m.reading ?? "—")}, L ${esc(m.listening ?? "—")}, W ${esc(m.writing ?? "—")}, S ${esc(m.speaking ?? "—")}`).join("\n")
        : `\n${w("noMocks", lang)}`);
      return head + lines.join("\n");
    }
    case "con": {
      const mentors = list<string>(d.mentors);
      return head + [
        `🏫 <b>${esc(d.center)}</b>${d.branch ? ` (${esc(d.branch)})` : ""}`,
        d.phone ? `☎️ ${esc(d.phone)}` : `☎️ ${w("noPhone", lang)}`,
        d.address ? `📍 ${esc(d.address)}` : "",
        mentors.length ? `👨‍🏫 ${w("mentor", lang)}: ${mentors.map(esc).join(", ")}` : "",
        `\n${w("callCentre", lang)}`,
      ].filter(Boolean).join("\n");
    }
  }
}

/** Text of a notification for Telegram, from its data (never the English title). */
export function renderNotification(kind: string, d: Json, tz = DEFAULT_TZ, lang: Lang = "uz"): string | null {
  const who = esc(d.student ?? w("yourChild", lang));
  const ru = lang === "ru";
  const W2 = (v: unknown) => when(v, tz, lang);
  const D = (v: unknown) => day(v, tz, lang);
  const S = (v: unknown) => som(v, lang);
  switch (kind) {
    case "attendance":
      if (d.status === "absent") return ru ? `❌ Пропуск урока: <b>${who}</b>.\n👥 ${esc(d.group ?? "")} · ${W2(d.at)}` : `❌ <b>${who}</b> darsga kelmadi.\n👥 ${esc(d.group ?? "")} · ${W2(d.at)}`;
      if (d.status === "late") return ru ? `⏰ Опоздание на урок: <b>${who}</b>.\n👥 ${esc(d.group ?? "")} · ${W2(d.at)}` : `⏰ <b>${who}</b> darsga kechikdi.\n👥 ${esc(d.group ?? "")} · ${W2(d.at)}`;
      return null;
    case "payment_due":
      return ru ? `💳 Напоминание: приближается срок оплаты ${S(d.balance ?? d.amount)} за <b>${who}</b>${d.due ? ` (${D(d.due)})` : ""}.`
        : `💳 Eslatma: <b>${who}</b> uchun ${S(d.balance ?? d.amount)} to‘lov muddati yaqinlashmoqda${d.due ? ` (${D(d.due)})` : ""}.`;
    case "payment_overdue":
      return ru ? `⚠️ Оплата ${S(d.balance ?? d.amount)} за <b>${who}</b> просрочена${d.due ? ` (${D(d.due)})` : ""}. Пожалуйста, оплатите в центре.`
        : `⚠️ <b>${who}</b> uchun ${S(d.balance ?? d.amount)} to‘lov muddati o‘tgan${d.due ? ` (${D(d.due)})` : ""}. Iltimos, markazda to‘lang.`;
    case "payment":
      return ru ? `✅ Оплата получена: <b>${who}</b> — ${S(d.amount)}${d.receipt ? `, чек ${esc(d.receipt)}` : ""}. Спасибо!`
        : `✅ To‘lov qabul qilindi: <b>${who}</b> — ${S(d.amount)}${d.receipt ? `, chek ${esc(d.receipt)}` : ""}. Rahmat!`;
    case "lesson_cancelled":
      return ru ? `🚫 Урок отменён: ${esc(d.group ?? "")} · ${W2(d.at)}.` : `🚫 Dars bekor qilindi: ${esc(d.group ?? "")} · ${W2(d.at)}.`;
    case "lesson_moved":
      return ru ? `🔁 Время урока изменилось: ${esc(d.group ?? "")}\n${d.from ? `Было: ${W2(d.from)}\n` : ""}Новое время: ${W2(d.at)}`
        : `🔁 Dars vaqti o‘zgardi: ${esc(d.group ?? "")}\n${d.from ? `Avval: ${W2(d.from)}\n` : ""}Yangi vaqt: ${W2(d.at)}`;
    case "mock_released": {
      // IELTS: overall band; Multilevel (0055): score out of 75 and a CEFR level
      const result = d.score != null ? `<b>${esc(d.score)}</b>${d.level ? ` (${esc(d.level)})` : ""}`
        : d.overall != null ? `<b>${esc(d.overall)}</b>` : "";
      return ru ? `📊 Опубликован результат mock${d.name ? `: «${esc(d.name)}»` : ""}${result ? `, общий балл ${result}` : ""}.\nПодробнее: «📊 Результаты».`
        : `📊 Mock natijasi e’lon qilindi${d.name ? `: «${esc(d.name)}»` : ""}${result ? `, umumiy ball ${result}` : ""}.\nBatafsil: “📊 Natijalar”.`;
    }
    case "weekly_report":
      return weeklyReport(who, d, lang);
    case "homework_reviewed": {
      // 0069: a teacher reviewed the work; score is a percentage
      const score = d.score == null || d.score === "" ? null : esc(d.score);
      return [ru ? `📝 Домашнее задание проверено: <b>${who}</b>` : `📝 Uy vazifasi tekshirildi: <b>${who}</b>`,
        `${d.title ? `«${esc(d.title)}»` : ru ? "Домашнее задание" : "Uy vazifasi"}${score != null ? `: <b>${score}%</b>` : ""}`,
        d.feedback ? `💬 ${ru ? "Комментарий учителя" : "O‘qituvchi izohi"}: ${esc(d.feedback)}` : ""].filter(Boolean).join("\n");
    }
    case "teacher_comment":
      // 0070: optional note from the teacher, plain text, escaped
      return `💬 ${ru ? "Комментарий учителя" : "O‘qituvchi izohi"}: <b>${who}</b>${d.author ? `\n👨‍🏫 ${esc(d.author)}` : ""}\n\n${esc(d.body ?? "")}`;
    case "announcement": {
      // 0069: written by the centre; plain text, escaped
      const from = [d.centre ? esc(d.centre) : "", d.group ? esc(d.group) : ""].filter(Boolean).join(" · ");
      return `📢 <b>${ru ? "Объявление" : "E’lon"}</b>${from ? ` · ${from}` : ""}\n\n${esc(d.body ?? "")}`;
    }
    default:
      return null;
  }
}

/** "2026-12-05" plus n days, as a plain date (no time zone shift). */
function addDays(date: string, n: number): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(t) ? "" : new Date(t + n * 86_400_000).toISOString().slice(0, 10);
}

/** Saturday report from 0056: the week, then only the lines that have something in them. */
function weeklyReport(who: string, d: Json, lang: Lang): string {
  const ru = lang === "ru";
  const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
  const week = /^\d{4}-\d{2}-\d{2}$/.test(String(d.week ?? "")) ? String(d.week) : null;
  const range = week ? `\n🗓 ${day(week, DEFAULT_TZ, lang)} – ${day(addDays(week, 6), DEFAULT_TZ, lang)}` : "";
  const lines = [`📋 ${ru ? "Недельный отчёт" : "Haftalik hisobot"}: <b>${who}</b>${range}`];
  const lessons = num(d.lessons), attended = num(d.attended);
  if (lessons) lines.push(ru ? `✅ На уроках: ${attended ?? 0}/${lessons}${attended === lessons ? " — был(а) на всех" : ""}`
    : `✅ Darslarda: ${attended ?? 0}/${lessons}${attended === lessons ? " — hammasida qatnashdi" : ""}`);
  const due = num(d.hw_due), done = num(d.hw_done);
  if (due) lines.push(ru ? `📚 Домашние задания: выполнено ${done ?? 0}/${due}` : `📚 Uy vazifasi: ${done ?? 0}/${due} bajarildi`);
  const coins = num(d.coins);
  if (coins) lines.push(`🪙 ${ru ? "Монеты" : "Tangalar"}: ${coins > 0 ? "+" : ""}${coins}`);
  if (d.mock) {
    const result = num(d.score) != null ? `${esc(d.score)}${d.level ? ` (${esc(d.level)})` : ""}` : num(d.band) != null ? esc(d.band) : null;
    if (result) lines.push(`📊 «${esc(d.mock)}»: <b>${result}</b>`);
  }
  lines.push(ru ? "Подробнее: «📊 Результаты» и «✅ Посещаемость»." : "Batafsil: “📊 Natijalar” va “✅ Davomat”.");
  return lines.join("\n");
}

/** What an invoice is for: the month, or the package or course instalment (0050, 0063). */
export function invoiceLabel(i: Json, lang: Lang = "uz"): string {
  const ru = lang === "ru";
  if (i.kind === "package") return ru ? `Пакет ${esc(i.seq ?? "")}${i.lessons ? ` (уроков: ${esc(i.lessons)})` : ""}` : `${esc(i.seq ?? "")}-paket${i.lessons ? ` (${esc(i.lessons)} dars)` : ""}`;
  if (i.kind === "course") {
    const part = i.of_n && Number(i.of_n) > 1 ? ` ${esc(i.seq)}/${esc(i.of_n)}` : "";
    return ru ? `Оплата курса${part}` : `Kurs to‘lovi${part}`;
  }
  return month(i.period, lang);
}

