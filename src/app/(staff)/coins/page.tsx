import Link from "next/link";
import { Coins, Gift, Trophy } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card, EmptyState, PageHeader, cn } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { KIND_LABEL, readRules, type CoinKind } from "@/lib/coins";
import { CoinRulesForm, DecidePrize, GiveCoins, ReverseCoins, ShopItemForm } from "./coin-forms";

export const metadata = { title: "Coins" };

/**
 * Coins (migration 0052). Staff see prize requests, the shop and recent
 * coins; teachers see their own groups' rankings. Coins come automatically;
 * only an academic manager the owner has authorized (Staff page) gives or
 * takes them back by hand, with a reason of at least 10 characters (founder
 * decision, migration 0079). The owner switches coins on and sets the
 * amounts. The database checks every role.
 */
export default async function CoinsPage({ searchParams }: PageProps<"/coins">) {
  const { supabase, workspace, isAdmin, isStaff, can, t, locale } = await requireAccess("/coins");
  // the role is not enough: the owner must also have authorized this membership (0079 C1)
  const adjust = can("adjust_coins") && !!(await supabase.from("coin_adjusters").select("membership_id")
    .eq("membership_id", workspace.membershipId).maybeSingle()).data;
  const L = intlLocale(locale);
  const owner = workspace.role === "owner";
  const sp = await searchParams;
  const { data: centre } = await supabase.from("centers").select("coins_enabled, coin_rules").eq("id", workspace.centerId).single();
  const enabled = !!centre?.coins_enabled;
  const rules = readRules(centre?.coin_rules);

  if (!enabled) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow={t("Students")} title={t("Coins")} description={t("Coins reward students for coming, doing homework on time and beating their own best band. They spend them in a prize shop you run.")} />
        <Card className="max-w-[680px] p-6">
          <h2 className="text-[16px] font-semibold">{t("Coins are switched off")}</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13px] text-muted-foreground">
            <li>{t("The largest awards are for a new personal best in a mock, so a student moving from 5.0 to 5.5 earns as much as one moving from 7.0 to 7.5.")}</li>
            <li>{t("Coins come only from things the system checks: attendance, homework marking and released mock results. Only an academic manager the owner has allowed can add or take away coins by hand, always with a reason, and every change is kept.")}</li>
            <li>{t("Students see their rank inside their own group only, and only first names of classmates. There is no list of the lowest scores.")}</li>
          </ul>
          <div className="mt-5">{owner ? <CoinRulesForm enabled={false} rules={rules} primary /> : <p className="text-[12.5px] text-muted-foreground">{t("The owner can switch coins on here.")}</p>}</div>
        </Card>
      </div>
    );
  }

  // groups this person can rank: staff see all active groups, a mentor their own
  let groupsQ = supabase.from("groups").select("id, name").eq("center_id", workspace.centerId).eq("status", "active").order("name");
  if (!isStaff) groupsQ = groupsQ.eq("mentor_id", workspace.membershipId);
  const [groups, items, requests, recent] = await Promise.all([
    groupsQ,
    supabase.from("coin_shop_items").select("id, name, description, price, stock, active, fee_percent").eq("center_id", workspace.centerId).order("price"),
    isStaff ? supabase.from("coin_redemptions").select("id, student_id, item_name, price, created_at, students(full_name)").eq("center_id", workspace.centerId).eq("status", "requested").order("created_at") : Promise.resolve({ data: [] }),
    isStaff ? supabase.from("coin_ledger").select("id, student_id, amount, kind, note, reverses, created_at, students(full_name)").eq("center_id", workspace.centerId).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
  ]);
  const groupList = groups.data ?? [];
  const groupId = typeof sp.group === "string" && groupList.some((g) => g.id === sp.group) ? sp.group : groupList[0]?.id;
  // staff and the group's teacher always get ids; rows without one are skipped
  const ranking = (groupId ? (await supabase.rpc("group_coin_ranking", { p_group: groupId })).data ?? [] : [])
    .flatMap((r) => (r.student_id ? [{ ...r, student_id: r.student_id }] : []));
  // latest closed week per student in the ranking (migration 0057)
  const streakOf = new Map<string, number>();
  if (ranking.length > 0) {
    const { data: weeks } = await supabase.from("study_weeks").select("student_id, streak, week_start")
      .in("student_id", ranking.map((r) => r.student_id)).order("week_start", { ascending: false }).limit(ranking.length * 12);
    for (const w of weeks ?? []) if (!streakOf.has(w.student_id)) streakOf.set(w.student_id, w.streak);
  }
  const reversed = new Set((recent.data ?? []).map((r) => r.reverses).filter(Boolean));
  const when = (s: string) => new Date(s).toLocaleString(L, { timeZone: "Asia/Tashkent", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Students")} title={t("Coins")} description={t("Rankings, teacher awards and the prize shop.")}
        actions={owner ? <CoinRulesForm enabled rules={rules} /> : undefined} />

      {isStaff && (requests.data ?? []).length > 0 && (
        <Card className="overflow-hidden">
          <h2 className="flex items-center gap-2 border-b border-border/60 px-5 py-3.5 text-[14px] font-semibold"><Gift className="h-4 w-4" /> {t("Prize requests")} <Badge tone="amber">{(requests.data ?? []).length}</Badge></h2>
          <ul className="divide-y divide-border/50">
            {(requests.data ?? []).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div><p className="text-[13px] font-medium">{r.students?.full_name} · {r.item_name}</p><p className="text-[12px] text-muted-foreground">{t("{n} coins", { n: r.price })} · {when(r.created_at)}</p></div>
                <DecidePrize id={r.id} label={`${r.students?.full_name ?? ""} · ${r.item_name}`} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold"><Trophy className="h-4 w-4" /> {t("This month in the group")}</h2>
            <div className="flex flex-wrap gap-1.5">
              {groupList.map((g) => (
                <Link key={g.id} href={`/coins?group=${g.id}`} className={cn("rounded-full border px-2.5 py-1 text-[11.5px]", g.id === groupId ? "border-[#12392B] bg-[#12392B] text-[#FAF5EF]" : "border-border/80 hover:bg-white")}>{g.name}</Link>
              ))}
            </div>
          </div>
          {!groupId ? <EmptyState icon={Trophy} title={t("No groups")} description={t("Groups you teach appear here.")} /> : ranking.length === 0 ? (
            <p className="p-6 text-[12.5px] text-muted-foreground">{t("No students in this group.")}</p>
          ) : (
            <ul className="divide-y divide-border/50">
              {ranking.map((r) => (
                <li key={r.student_id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-right text-[12px] font-semibold text-muted-foreground">{r.rank}</span>
                    <Link href={`/students/${r.student_id}`} className="text-[13px] font-medium hover:underline">{r.name}</Link>
                  </div>
                  <div className="flex items-center gap-3">
                    {(streakOf.get(r.student_id) ?? 0) > 0 && (
                      <span className="text-[11.5px] text-muted-foreground" title={t("Study weeks in a row")}>{t("{n} wk streak", { n: streakOf.get(r.student_id) ?? 0 })}</span>
                    )}
                    <span className="text-[13px] font-semibold">{t("{n} coins", { n: r.earned })}</span>
                    {adjust && <GiveCoins studentId={r.student_id} name={r.name} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold"><Gift className="h-4 w-4" /> {t("Prize shop")}</h2>
            {isAdmin && <ShopItemForm feeCap={rules.fee_prize_cap} />}
          </div>
          {(items.data ?? []).length === 0 ? <p className="p-5 text-[12.5px] text-muted-foreground">{t("No prizes yet. Merch, a free extra mock or a one-to-one speaking session work well.")}</p> : (
            <ul className="divide-y divide-border/50">
              {(items.data ?? []).map((i) => (
                <li key={i.id} className={cn("flex items-center justify-between gap-3 px-5 py-2.5", !i.active && "opacity-60")}>
                  <div><p className="text-[13px] font-medium">{i.name}</p><p className="text-[11.5px] text-muted-foreground">{t("{n} coins", { n: i.price })}{i.fee_percent ? ` · ${t("{n}% off the fee", { n: i.fee_percent })}` : ""} · {i.stock == null ? t("unlimited") : t("{n} left", { n: i.stock })}{!i.active ? ` · ${t("hidden")}` : ""}</p></div>
                  {isAdmin && <ShopItemForm item={i} feeCap={rules.fee_prize_cap} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {isStaff && (
        <Card className="overflow-hidden">
          <h2 className="flex items-center gap-2 border-b border-border/60 px-5 py-3.5 text-[14px] font-semibold"><Coins className="h-4 w-4" /> {t("Recent coins")}</h2>
          {(recent.data ?? []).length === 0 ? <p className="p-5 text-[12.5px] text-muted-foreground">{t("No coins yet. They appear as lessons are marked and homework is handed in.")}</p> : (
            <ul className="divide-y divide-border/50">
              {(recent.data ?? []).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-[12.5px]">
                  <span><span className="font-medium">{r.students?.full_name}</span> · {t(KIND_LABEL[r.kind as CoinKind])}{r.note ? ` · ${r.note}` : ""} <span className="text-muted-foreground">· {when(r.created_at)}</span></span>
                  <span className="flex items-center gap-3">
                    <span className={cn("font-semibold", r.amount < 0 && "text-[#B4483D]")}>{r.amount > 0 ? "+" : ""}{r.amount}</span>
                    {adjust && !reversed.has(r.id) && !["reversal", "redemption", "refund", "expiry"].includes(r.kind) && <ReverseCoins id={r.id} label={`${r.students?.full_name ?? ""} · ${r.amount}`} />}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
