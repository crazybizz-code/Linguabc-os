import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ExternalLink, FileText } from "lucide-react";
import { getPortalContext } from "@/lib/portal/context";
import { PortalCard } from "@/components/portal/cards";
import { MaterialView } from "@/components/library/material";
import { buttonSecondary } from "@/components/ui/primitives";
import { fileView, hostOf, MATERIALS_BUCKET } from "@/lib/learning";
import { DoneButton } from "../done-button";

export const metadata = { title: "Materials" };

/** One material, opened by a student. RLS returns it only from a published topic of a group they are in. */
export default async function StudentMaterialPage({ params }: PageProps<"/student/materials/[id]">) {
  const { id } = await params;
  const { supabase, t, children } = await getPortalContext("student");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: m } = await supabase.from("learning_materials").select("id, kind, title, body, url, file_path, file_name, library_item_id, learning_units(title)").eq("id", id).maybeSingle();
  if (!m) notFound();
  const me = children[0];
  const view = fileView(m.file_path);
  const [{ data: mark }, { data: item }, { data: file }] = await Promise.all([
    me ? supabase.from("learning_progress").select("material_id").eq("material_id", id).eq("student_id", me.id).maybeSingle() : Promise.resolve({ data: null }),
    m.library_item_id
      ? supabase.from("library_items").select("kind, title, body_html, body_format, audio_url, transcript, author, source_name, licence, source_url").eq("id", m.library_item_id).maybeSingle()
      : Promise.resolve({ data: null }),
    // an hour; Word and PowerPoint files download under their own name
    m.file_path
      ? supabase.storage.from(MATERIALS_BUCKET).createSignedUrl(m.file_path, 3600, view === "document" ? { download: m.file_name ?? true } : undefined)
      : Promise.resolve({ data: null }),
  ]);
  const href = file?.signedUrl;
  return (
    <>
      <Link href="/student/materials" className="inline-flex items-center gap-1 px-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11"><ChevronLeft className="h-4 w-4" /> {t("Materials")}</Link>
      <PortalCard>
        <p className="text-[12px] text-muted-foreground">{m.learning_units?.title}</p>
        <h1 className="mt-0.5 text-[19px] font-semibold leading-snug tracking-[-0.02em]">{m.title}</h1>
        <div className="mt-4">
          {m.kind === "note" && <div className="library-prose whitespace-pre-line">{m.body}</div>}
          {m.kind === "link" && m.url && (
            <>
              <a href={m.url} target="_blank" rel="noopener noreferrer" className={`${buttonSecondary} w-full`}><ExternalLink className="h-4 w-4" /> {t("Open the link")}</a>
              <p className="mt-2 truncate text-[11.5px] text-muted-foreground">{hostOf(m.url)}</p>
            </>
          )}
          {m.kind === "library" && (item ? <MaterialView item={item} t={t} /> : <p className="text-[13px] text-muted-foreground">{t("This library item is no longer available.")}</p>)}
          {m.kind === "file" && (!href ? <p className="text-[13px] text-[#B4483D]">{t("The file could not be loaded. Refresh the page.")}</p>
            : view === "audio" ? <audio controls preload="none" src={href} className="w-full" />
            // a signed private file: next/image would cache it on a public path
            // eslint-disable-next-line @next/next/no-img-element
            : view === "image" ? <a href={href} target="_blank" rel="noopener noreferrer"><img src={href} alt={m.title} className="w-full rounded-[12px]" /></a>
            : <a href={href} target="_blank" rel="noopener noreferrer" className={`${buttonSecondary} w-full`}><FileText className="h-4 w-4" /> {t(view === "pdf" ? "Open the file" : "Download the file")}</a>)}
        </div>
      </PortalCard>
      {me && <DoneButton id={m.id} done={!!mark} />}
    </>
  );
}
