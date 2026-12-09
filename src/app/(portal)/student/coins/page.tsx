import { Coins, Flame, Gift, Trophy } from "lucide-react";
import { getPortalContext } from "@/lib/portal/context";
import { PortalCard, Stat } from "@/components/portal/cards";
import { Badge, cn } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { KIND_LABEL, readStreak, type CoinKind } from "@/lib/coins";
import { RequestPrize } from "./request-button";

export const metadata = { title: "Coins" };

/** The student's coins, the centre's prize shop and their group's ranking this month. */
export default async function StudentCoins() {
  const ctx = await getPortalContext("student");
  const { supabase, t, workspace } = ctx;
  const L = intlLocale(ctx.locale);
  const me = ctx.children[0];
  const { data: centre } = await supabase.from("centers").select("coins_enabled").eq("id", workspace.centerId).maybeSingle();
  if (!me || !centre?.coins_enabled) {
    return <PortalCard><p className="text-[13px] text-muted-foreground">{t("Your centre does not use coins yet.")}</p></PortalCard>;
  }
  const [bal, history, items, requests, groups, streakRes] = await Promise.all([
    supabase.from("coin_balances").select("balance, earned").eq("student_id", me.id).maybeSingle(),
    supabase.from("coin_ledger").select("id, amount, kind, note, created_at").eq("student_id", me.id).order("created_at", { ascending: false }).limit(30),
    supabase.from("coin_shop_items").select("id, name, description, price, stock, fee_percent").eq("center_id", workspace.centerId).eq("active", true).order("price"),
    supabase.from("coin_redemptions").select("id, item_name, price, status, note, created_at").eq("student_id", me.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("enrollments").select("group_id, groups(name)").eq("student_id", me.id).eq("status", "active"),
    supabase.rpc("student_streak", { p_student: me.id }),
  ]);
  const expiring = (await supabase.rpc("coins_expiring", { p_student: me.id })).data as { amount: number; on: string } | null;
  const streak = readStreak(streakRes.data);
  const WEEK_TONE = { study: "bg-[#5E8C4A]", frozen: "bg-[#D9A441]", missed: "bg-[#D8D4CC]" } as const;
  const balance = bal.data?.balance ?? 0;
  const rankings = await Promise.all((groups.data ?? []).map(async (g) => ({
    id: g.group_id, name: g.groups?.name ?? "", rows: (await supabase.rpc("group_coin_ranking", { p_group: g.group_id })).data ?? [],
  })));
  const day = (s: string) => new Date(s).toLocaleDateString(L, { timeZone: "Asia/Tashkent", day: "numeric", month: "short" });
  const STATUS: Record<string, "amber" | "green" | "neutral"> = { requested: "amber", approved: "green", rejected: "neutral", cancelled: "neutral" };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat label={t("Coins to spend")} value={balance} />
        <Stat label={t("Earned in total")} value={bal.data?.earned ?? 0} />
      </div>
      {expiring && expiring.amount > 0 && (
        <p className="rounded-[12px] border border-[#E8D3A8] bg-[#FBF3E2] px-4 py-3 text-[12.5px]">
          {t("{n} coins expire on {date}. Spend them in the prize shop before then.", { n: expiring.amount, date: day(expiring.on) })}
        </p>
      )}

      {streak && (
        <PortalCard icon={Flame} title={t("Study streak")}>
          <p className="text-[22px] font-semibold leading-tight">{t("{n} weeks in a row", { n: streak.streak })}</p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {t("Best: {n}", { n: streak.best })} · {t("Free misses left this month: {n}", { n: streak.freezes_left })} · {t("Next bonus at week {n}", { n: streak.next_bonus_at })}
          </p>
          {streak.weeks.length > 0 && (
            <div className="mt-3 flex gap-1.5" aria-label={t("Last weeks")}>
              {streak.weeks.map((w) => (
                <span key={w.week} role="img" className={cn("h-6 flex-1 rounded-[6px]", WEEK_TONE[w.status])}
                  aria-label={`${day(w.week)}: ${t(w.status === "study" ? "Study week" : w.status === "frozen" ? "Free miss used" : "Missed")}`}
                  title={`${day(w.week)}: ${t(w.status === "study" ? "Study week" : w.status === "frozen" ? "Free miss used" : "Missed")} · ${t("Lessons {a}/{b}", { a: w.attended, b: w.lessons })} · ${t("Homework {a}/{b}", { a: w.hw_done, b: w.hw_due })}`} />
              ))}
            </div>
          )}
          <p className="mt-3 text-[12px] text-muted-foreground">{t("A study week: come to at least one lesson and hand in every homework due that week, on time. Weeks without lessons don't count against you.")}</p>
        </PortalCard>
      )}

      {rankings.filter((r) => r.rows.length > 0).map((r) => (
        <PortalCard key={r.id} icon={Trophy} title={t("{group} this month", { group: r.name })}>
          <ul className="space-y-1.5 text-[13px]">
            {r.rows.slice(0, 5).concat(r.rows.filter((x, i) => i >= 5 && x.is_me)).map((x, i) => (
              <li key={x.student_id ?? `${x.rank}-${i}`} className={cn("flex justify-between rounded-[8px] px-2 py-1", x.is_me && "bg-[#E7EFE4] font-semibold")}>
                <span>{x.rank}. {x.name}</span><span>{x.earned}</span>
              </li>
            ))}
          </ul>
        </PortalCard>
      ))}

      <PortalCard icon={Gift} title={t("Prize shop")}>
        {(items.data ?? []).length === 0 ? <p className="text-[13px] text-muted-foreground">{t("No prizes yet.")}</p> : (
          <ul className="divide-y divide-border/50">
            {(items.data ?? []).map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
                <div><p className="text-[13px] font-medium">{i.name}</p>
                  <p className="text-[11.5px] text-muted-foreground">{t("{n} coins", { n: i.price })}{i.fee_percent ? ` · ${t("{n}% off the fee", { n: i.fee_percent })}` : ""}{i.description ? ` · ${i.description}` : ""}{i.stock != null ? ` · ${t("{n} left", { n: i.stock })}` : ""}</p></div>
                <RequestPrize itemId={i.id} disabled={balance < i.price || i.stock === 0} fee={!!i.fee_percent} />
              </li>
            ))}
          </ul>
        )}
        {(requests.data ?? []).length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-border/60 pt-3 text-[12px]">
            {(requests.data ?? []).map((r) => (
              <li key={r.id} className="flex justify-between gap-2"><span>{r.item_name} · {day(r.created_at)}{r.note ? ` · ${r.note}` : ""}</span>
                <Badge tone={STATUS[r.status]}>{t(r.status === "requested" ? "Waiting" : r.status === "approved" ? "Handed over" : "Returned")}</Badge></li>
            ))}
          </ul>
        )}
      </PortalCard>

      <PortalCard icon={Coins} title={t("How you earned them")}>
        {(history.data ?? []).length === 0 ? <p className="text-[13px] text-muted-foreground">{t("Come to lessons, hand homework in on time and beat your best mock band to earn coins.")}</p> : (
          <ul className="space-y-1.5 text-[12.5px]">
            {(history.data ?? []).map((h) => (
              <li key={h.id} className="flex justify-between gap-3">
                <span>{t(KIND_LABEL[h.kind as CoinKind])}{h.note ? ` · ${h.note}` : ""} <span className="text-muted-foreground">· {day(h.created_at)}</span></span>
                <span className={cn("font-semibold", h.amount < 0 && "text-[#B4483D]")}>{h.amount > 0 ? "+" : ""}{h.amount}</span>
              </li>
            ))}
          </ul>
        )}
      </PortalCard>
    </div>
  );
}
