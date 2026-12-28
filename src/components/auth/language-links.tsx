import Link from "next/link";
import { withParams, type Lang } from "@/lib/auth/portals";

const LANGS: [Lang, string][] = [["uz", "O‘zbekcha"], ["ru", "Русский"], ["en", "English"]];

/** UZ / RU / EN for visitors, as on the landing page: the language is in the address. */
export function LanguageLinks({ path, lang, next, label }: { path: string; lang: Lang; next: string; label: string }) {
  return (
    <nav aria-label={label} className="flex gap-0.5 text-[11.5px]">
      {LANGS.map(([code, name]) => (
        <Link key={code} href={withParams(path, code, next)} replace hrefLang={code} title={name} aria-current={code === lang ? "true" : undefined}
          className={`rounded-full px-2.5 py-1.5 ${code === lang ? "bg-[#12392B]/[0.08] font-medium text-[#12392B]" : "text-muted-foreground hover:text-[#12392B]"}`}>
          {code.toUpperCase()}
        </Link>
      ))}
    </nav>
  );
}
