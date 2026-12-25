import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "@/components/ui/primitives";
import { LeadForm } from "./form";
import { FORM_COPY, FORM_LANGS, isFormLang } from "./copy";

/** The centre's public lead form (0089). Null: no such centre, or its form is off. */
const openForm = cache(async (slug: string) => {
  if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(slug)) return null;
  const admin = createAdminClient();
  if (!admin) throw new Error("The lead form needs SUPABASE_SECRET_KEY.");
  const { data, error } = await admin.rpc("lead_form_open", { p_slug: slug });
  if (error) throw new Error(error.message);
  return data;
});

export async function generateMetadata({ params, searchParams }: PageProps<"/c/[slug]">): Promise<Metadata> {
  const form = await openForm((await params).slug);
  if (!form) return { title: "Jamy", robots: { index: false } };
  const { lang } = await searchParams;
  const c = FORM_COPY[isFormLang(lang) ? lang : "uz"];
  const description = form.with_test ? c.introTest : c.intro;
  return { title: { absolute: form.name }, description, openGraph: { title: `${form.name}: ${c.title}`, description } };
}

export default async function LeadFormPage({ params, searchParams }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const form = await openForm(slug);
  if (!form) notFound();
  const { lang: rawLang, s } = await searchParams;
  const lang = isFormLang(rawLang) ? rawLang : "uz";
  const source = s === "instagram" || s === "telegram" ? s : "website";

  return (
    <div lang={lang} className="flex min-h-screen flex-col bg-[#F5ECE8] px-5 py-6">
      <header className="mx-auto flex w-full max-w-[480px] items-center justify-between gap-4">
        <p className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.02em] text-[#17211D]">{form.name}</p>
        <nav className="flex shrink-0 rounded-[11px] border border-border/80 bg-[#FCF8F4] p-0.5 text-[12px]">
          {FORM_LANGS.map((l) => (
            <Link key={l} href={`/c/${slug}?lang=${l}${source === "website" ? "" : `&s=${source}`}`} replace scroll={false}
              aria-current={l === lang ? "true" : undefined}
              className={cn("rounded-[9px] px-2.5 py-1.5 uppercase", l === lang ? "bg-[#12392B] text-[#FAF5EF]" : "text-[#3B4A42]")}>{l}</Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[480px] flex-1 py-8">
        <LeadForm slug={slug} centre={form.name} source={source} questions={form.questions} copy={FORM_COPY[lang]} />
      </main>
      <footer className="text-center text-[11.5px] text-muted-foreground"><Link href={`/?lang=${lang}`} className="hover:underline">Jamy</Link></footer>
    </div>
  );
}
