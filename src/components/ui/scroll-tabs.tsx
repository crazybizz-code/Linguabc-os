"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/components/ui/primitives";

/** A row of tabs that slides sideways on a narrow phone, with the open tab always in sight. */
export function ScrollTabs({ className, children }: { className?: string; children: ReactNode }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const r = row.current, on = r?.querySelector<HTMLElement>("[aria-current]");
    if (r && on) r.scrollLeft = on.offsetLeft - (r.clientWidth - on.offsetWidth) / 2;
  });
  return <nav ref={row} className={cn("relative overflow-x-auto [scrollbar-width:none]", className)}>{children}</nav>;
}
