"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { BookOpen, CalendarCheck, ClipboardList, Home, TrendingUp, User, Wallet, type LucideIcon, Coins, MessageCircle } from "lucide-react";
import { Bell, Dumbbell, FolderOpen, Map as Route, Sparkles } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { ChatBadge } from "@/components/chat/unread";
import { TabBar } from "@/components/ui/tab-bar";
import type { PortalItem } from "@/lib/portal/nav";

const ICONS: Record<string, LucideIcon> = { home: Home, chat: MessageCircle, homework: BookOpen, materials: FolderOpen, mocks: ClipboardList, progress: TrendingUp, coins: Coins, attendance: CalendarCheck, schedule: CalendarCheck, payments: Wallet, profile: User, plan: Route, practice: Dumbbell, notifications: Bell };

/** Mobile-first frame shared by the parent and student portals. */
export function PortalShell({
  title,
  centerName,
  base,
  nav,
  bell,
  children,
}: {
  title: string;
  centerName: string;
  base: "/parent" | "/student";
  nav: { items: PortalItem[]; tabs: string[] };
  bell?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const t = useT();
  const child = search.get("child");
  const withChild = (href: string) => (child ? `${href}?child=${child}` : href);

  const { items } = nav;
  const isActive = (href: string) => (href.split("?")[0] === base ? pathname === base : pathname.startsWith(href.split("?")[0]));
  const item = (i: PortalItem) => ({ href: withChild(i.href), label: i.label, icon: ICONS[i.key] ?? Home, chat: i.key === "chat" });

  return (
    <div className="has-tabbar portal min-h-dvh bg-[#F5ECE8]">
      <div className="mx-auto min-h-dvh max-w-[520px] pb-[calc(var(--tabbar)+2rem)] lg:pb-24">
        <header className="flex items-center gap-2.5 px-5 pb-3 pt-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[#12392B]">
            <Sparkles className="h-[14px] w-[14px] text-[#E8DCCB]" strokeWidth={1.9} />
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold tracking-[-0.02em] text-[#17211D]">{t(title)}</div>
            <div className="text-[10px] uppercase tracking-[0.09em] text-[#7A8F7F]">{centerName}</div>
          </div>
          <div className="ml-auto">{bell}</div>
        </header>
        <main className="space-y-3 px-4">{children}</main>
      </div>
      <TabBar className="lg:hidden" isActive={isActive} sections={[{ items: items.map(item) }]}
        tabs={nav.tabs.map((k) => item(items.find((i) => i.key === k)!))}
        header={<div className="leading-tight"><p className="text-[14px] font-medium">{t(title)}</p><p className="mt-0.5 truncate text-[12px] text-[#C9DACF]">{centerName}</p></div>} />
      <nav className="fixed inset-x-0 bottom-0 z-10 hidden border-t border-border/70 bg-[#FCF8F4]/95 backdrop-blur lg:block print:!hidden">
        <ul className="mx-auto grid max-w-[520px] overflow-x-auto" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(52px, 1fr))` }}>
          {items.map((i) => {
            const Icon = ICONS[i.key] ?? Home;
            const active = isActive(i.href);
            return (
              <li key={i.key}>
                <Link href={withChild(i.href)} className={cn("relative flex flex-col items-center gap-1 py-2.5", items.length > 5 ? "text-[10px]" : "text-[11px]", active ? "font-medium text-[#12392B]" : "text-muted-foreground")}>
                  <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.7} />
                  {i.key === "chat" && <ChatBadge className="absolute left-1/2 top-1" />}
                  <span className="max-w-full truncate px-0.5">{t(i.label)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

