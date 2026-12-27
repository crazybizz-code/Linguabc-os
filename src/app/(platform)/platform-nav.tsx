"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, Cpu, FileUp, LayoutGrid, Library, Mic, type LucideIcon } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";

const ITEMS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/platform", label: "Overview", icon: LayoutGrid },
  { href: "/platform/centres", label: "Centres", icon: Building2 },
  { href: "/platform/tests", label: "Jamy tests", icon: Library },
  { href: "/platform/podcasts", label: "Jamy podcasts", icon: Mic },
  { href: "/platform/library", label: "Library import", icon: FileUp },
  { href: "/platform/ai", label: "Jamy AI", icon: Cpu },
];
const active = (path: string, href: string) => (href === "/platform" ? path === href : path === href || path.startsWith(href + "/"));

/** The Jamy platform menu: platform-wide content and configuration, no centre data. */
export function PlatformNav({ mobile = false }: { mobile?: boolean }) {
  const path = usePathname();
  const t = useT();
  if (mobile) {
    return (
      <nav className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:hidden">
        {ITEMS.map((i) => (
          <Link key={i.href} href={i.href} className={cn("whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12.5px]",
            active(path, i.href) ? "bg-[#2A2340] text-[#F4F1FA]" : "bg-[#FCF8F4] text-[#3B4A42]")}>{t(i.label)}</Link>
        ))}
      </nav>
    );
  }
  return (
    <ul className="space-y-0.5">
      {ITEMS.map((i) => {
        const Icon = i.icon;
        return (
          <li key={i.href}>
            <Link href={i.href} className={cn("flex h-10 items-center gap-3 rounded-[11px] px-3 text-[13.5px] transition-colors",
              active(path, i.href) ? "bg-[#F4F1FA] font-medium text-[#2A2340]" : "text-[#CFC8E2] hover:bg-white/[0.07]")}>
              <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.7} /> {t(i.label)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
