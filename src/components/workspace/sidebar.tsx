"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { TabBar } from "@/components/ui/tab-bar";
import {
  BookOpen,
  CreditCard,
  ClipboardList,
  BarChart3,
  ClipboardCheck,
  Building2,
  HeartHandshake,
  LayoutGrid,
  Layers,
  Settings,
  ShieldCheck,
  Sparkles,
  LifeBuoy,
  TrendingUp,
  Users,
  Wallet,
  Library,
  Mic,
  Home,
  CalendarDays,
  GraduationCap,
  Bell,
  Inbox,
  Receipt,
  Banknote,
  Coins,
  Megaphone,
  Cpu,
  MessageCircle,
  CircleUser,
  type LucideIcon,
} from "lucide-react";
import { Avatar, cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { ChatBadge } from "@/components/chat/unread";
import { menuFor, mobileMenu, type NavIcon, type NavItem } from "@/lib/auth/nav";
import { canOpen, type StaffRole } from "@/lib/auth/access";

// Each role gets its own menu (src/lib/auth/nav.ts); pages not built yet show as "Soon".

const SOON = new Set<string>([]);

const ICONS: Record<NavIcon, LucideIcon> = {
  overview: LayoutGrid, today: Home, branches: Building2, groups: Layers, leads: Inbox, students: Users,
  schedule: CalendarDays, attendance: ClipboardCheck, homework: BookOpen, mocks: ClipboardList, progress: TrendingUp,
  analytics: BarChart3, academic: GraduationCap, ai: Cpu, payments: Wallet, parents: HeartHandshake,
  announcements: Megaphone, reports: BarChart3, finance: Receipt, payroll: Banknote, coins: Coins, staff: ShieldCheck,
  mentors: GraduationCap, notifications: Bell, library: Library, podcast: Mic, platform: ShieldCheck,
  chat: MessageCircle,
  subscription: CreditCard, help: LifeBuoy, settings: Settings, profile: CircleUser,
};

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

export function Sidebar({ name, role, roleLabel, isPlatformAdmin = false, payroll = false }: {
  name: string; role: string; roleLabel: string; isPlatformAdmin?: boolean; payroll?: boolean;
}) {
  const pathname = usePathname();
  const t = useT();
  const { sections } = menuFor(role, isPlatformAdmin, payroll);

  return (
    <aside className="sticky top-4 hidden print:!hidden h-[calc(100vh-2rem)] w-[248px] shrink-0 flex-col rounded-[22px] bg-[#12392B] px-3.5 py-5 text-[#FAF5EF] lg:flex">
      <div className="px-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[#FCF8F4]/[0.12]">
            <Sparkles className="h-4 w-4 text-[#E8DCCB]" strokeWidth={1.8} />
          </div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-[-0.02em]">Jamy</div>
            <div className="text-[10px] tracking-[0.09em] text-[#7E9A8B]">ACADEMIC OS</div>
          </div>
        </div>
        <span className="mt-3 inline-block rounded-full bg-[#FCF8F4]/[0.1] px-2.5 py-1 text-[10.5px] text-[#C9DACF]">
          {t("{role} workspace", { role: roleLabel })}
        </span>
      </div>

      <nav className="mt-4 flex-1 space-y-4 overflow-y-auto">
        {sections.map((s) => {
          const items = s.items;
          return (
            <div key={s.title}>
              <p className="px-3 pb-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#7E9A8B]">{t(s.title)}</p>
              <ul className="space-y-0.5">
                {items.map((i) => {
                  const soon = SOON.has(i.href);
                  const active = isActive(pathname, i.href);
                  const Icon = ICONS[i.icon];
                  const inner = (
                    <>
                      <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.7} />
                      <span className="flex-1">{t(i.label)}</span>
                      {i.href === "/chat" && <ChatBadge />}
                      {soon && <span className="rounded-full bg-[#FCF8F4]/[0.08] px-1.5 py-0.5 text-[9.5px] text-[#8FAA9C]">{t("Soon")}</span>}
                    </>
                  );
                  const cls = cn(
                    "flex h-10 items-center gap-3 rounded-[11px] px-3 text-[13.5px] transition-colors",
                    active ? "bg-[#FCF8F4] font-medium text-[#12392B]" : "text-[#C9DACF] hover:bg-[#FCF8F4]/[0.07]",
                    soon && "cursor-default opacity-60 hover:bg-transparent",
                  );
                  return (
                    <li key={i.href + i.label}>
                      {soon ? <span className={cls}>{inner}</span> : <Link href={i.href} className={cls}>{inner}</Link>}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-[#FCF8F4]/[0.1] pt-3">
        <Link href="/help" className={cn("flex h-10 items-center gap-3 rounded-[11px] px-3 text-[13.5px]",
          isActive(pathname, "/help") ? "bg-[#FCF8F4] font-medium text-[#12392B]" : "text-[#C9DACF] hover:bg-[#FCF8F4]/[0.07]")}>
          <LifeBuoy className="h-[17px] w-[17px]" strokeWidth={1.7} /> {t("Help")}
        </Link>
        {canOpen(role as StaffRole, "/settings") && (SOON.has("/settings") ? (
          <span className="flex h-10 cursor-default items-center gap-3 rounded-[11px] px-3 text-[13.5px] text-[#C9DACF] opacity-60">
            <Settings className="h-[17px] w-[17px]" strokeWidth={1.7} /> {t("Settings")}
            <span className="ml-auto rounded-full bg-[#FCF8F4]/[0.08] px-2 py-0.5 text-[10px] text-[#7E9A8B]">{t("Soon")}</span>
          </span>
        ) : (
          <Link href="/settings" className={cn("flex h-10 items-center gap-3 rounded-[11px] px-3 text-[13.5px]",
            isActive(pathname, "/settings") ? "bg-[#FCF8F4] font-medium text-[#12392B]" : "text-[#C9DACF] hover:bg-[#FCF8F4]/[0.07]")}>
            <Settings className="h-[17px] w-[17px]" strokeWidth={1.7} /> {t("Settings")}
          </Link>
        ))}
        <Link href="/profile" className="mt-2 flex items-center gap-2.5 rounded-[12px] bg-[#FCF8F4]/[0.07] px-2.5 py-2 hover:bg-[#FCF8F4]/[0.12]">
          <Avatar name={name} size="sm" />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[12.5px] font-medium">{name}</div>
            <div className="text-[10.5px] text-[#8FAA9C]">{roleLabel}</div>
          </div>
        </Link>
      </div>
    </aside>
  );
}

/** Phones and tablets: a bar at the bottom and a More sheet with the whole menu. */
export function MobileNav({ name, role, roleLabel, isPlatformAdmin = false, payroll = false, footer }: {
  name: string; role: string; roleLabel: string; isPlatformAdmin?: boolean; payroll?: boolean; footer?: ReactNode;
}) {
  const pathname = usePathname();
  const { tabs, sections } = mobileMenu(role, isPlatformAdmin, payroll);
  const item = (i: NavItem) => ({ href: i.href, label: i.label, icon: ICONS[i.icon], chat: i.icon === "chat" });
  const shown = (items: NavItem[]) => items.filter((i) => !SOON.has(i.href)).map(item);
  return (
    <TabBar className="lg:hidden" isActive={(href) => isActive(pathname, href)}
      tabs={shown(tabs)} sections={sections.map((s) => ({ title: s.title, items: shown(s.items) }))} footer={footer}
      header={<div className="flex items-center gap-3"><Avatar name={name} /><div className="min-w-0 leading-tight">
        <p className="truncate text-[14px] font-medium">{name}</p><p className="mt-0.5 text-[12px] text-[#C9DACF]">{roleLabel}</p></div></div>} />
  );
}
