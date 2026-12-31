"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Menu, X, type LucideIcon } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { ChatBadge } from "@/components/chat/unread";
import { useT } from "@/i18n/client";

export type TabItem = { href: string; label: string; icon: LucideIcon; chat?: boolean };

/**
 * The phone's menu, for staff and both portals: up to four pages in a bar at
 * the bottom, and "More" with every page the person has. What is in it comes
 * from the same list as the desktop menu (lib/auth/nav.ts, lib/portal/nav.ts).
 */
export function TabBar({ tabs, sections, isActive, header, footer, className }: {
  tabs: TabItem[]; sections: { title?: string; items: TabItem[] }[]; isActive: (href: string) => boolean;
  header?: ReactNode; footer?: ReactNode; className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = sheet.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  const elsewhere = !tabs.some((i) => isActive(i.href));
  const chatInBar = tabs.some((i) => i.chat);
  const slot = (on: boolean) => cn("relative flex h-[60px] w-full flex-col items-center justify-center gap-1 px-0.5 text-center text-[10.5px] leading-[1.1]",
    on ? "font-semibold text-[#12392B]" : "text-[#5F6B66]");
  const icon = (Icon: LucideIcon, on: boolean) => (
    <span className={cn("flex h-7 w-12 shrink-0 items-center justify-center rounded-full", on && "bg-[#12392B] text-[#FAF5EF]")}><Icon className="h-[19px] w-[19px]" strokeWidth={1.8} aria-hidden /></span>
  );
  return (
    <>
      <nav aria-label={t("Menu")} data-tabbar className={cn("fixed inset-x-0 bottom-0 z-20 border-t border-border/70 bg-[#FCF8F4]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur print:hidden", className)}>
        <ul className="mx-auto grid max-w-[560px] grid-flow-col auto-cols-fr">
          {tabs.map((i) => (
            <li key={i.href} className="min-w-0">
              <Link href={i.href} aria-current={isActive(i.href) ? "page" : undefined} className={slot(isActive(i.href))}>
                {icon(i.icon, isActive(i.href))}
                {i.chat && <ChatBadge className="absolute left-1/2 top-1 ml-1.5" />}
                <span data-label>{t(i.label)}</span>
              </Link>
            </li>
          ))}
          <li className="min-w-0">
            <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} className={slot(elsewhere)}>
              {icon(Menu, elsewhere)}
              {!chatInBar && <ChatBadge className="absolute left-1/2 top-1 ml-1.5" />}
              <span data-label>{t("More")}</span>
            </button>
          </li>
        </ul>
      </nav>
      <dialog ref={sheet} aria-label={t("Menu")} onClose={() => setOpen(false)} onClick={(e) => e.target === sheet.current && setOpen(false)}
        className={cn("mx-auto mb-0 mt-auto w-full max-w-[560px] overflow-hidden rounded-t-[22px] bg-[#F5ECE8] p-0 text-[#17211D] backdrop:bg-[#17211D]/55 print:hidden", className)}>
        {open && (
          <div className="flex max-h-[86dvh] flex-col">
            <div className="flex items-center gap-3 bg-[#12392B] px-4 py-3.5 text-[#FAF5EF]">
              <div className="min-w-0 flex-1">{header}</div>
              <button type="button" onClick={() => setOpen(false)} aria-label={t("Close")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FCF8F4]/[0.12]"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 overflow-y-auto overscroll-contain px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
              {sections.map((s, k) => (
                <section key={s.title ?? k}>
                  {s.title && <h2 className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t(s.title)}</h2>}
                  <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {s.items.map((i) => (
                      <li key={i.href} className="min-w-0">
                        <Link href={i.href} onClick={() => setOpen(false)} aria-current={isActive(i.href) ? "page" : undefined}
                          className={cn("flex h-full min-h-[52px] items-center gap-2 rounded-[14px] border px-2.5 py-2 text-[13px] leading-tight",
                            isActive(i.href) ? "border-[#12392B] bg-[#12392B] font-medium text-[#FAF5EF]" : "border-border/70 bg-[#FCF8F4] text-[#17211D]")}>
                          <i.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.7} aria-hidden />
                          <span data-label className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t(i.label)}</span>
                          {i.chat && <ChatBadge />}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {footer && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-4">{footer}</div>}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
