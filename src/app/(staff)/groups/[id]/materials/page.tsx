import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, FolderOpen } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card, EmptyState, PageHeader, Progress } from "@/components/ui/primitives";
import { MaterialIcon } from "@/components/learning/icon";
import { MATERIALS_BUCKET } from "@/lib/learning";
import { AddMaterial, MaterialActions, NewUnit, UnitActions } from "./manage";

export const metadata = { title: "Materials" };

type Done = { total: number; students: { id: string; name: string; done: number; units: Record<string, number> }[] };

/**
 * One group's learning materials by topic, and which students have done them.
 * The group's mentor and the academic manager change them; the owner and the
 * admin read (the database enforces it, 0084).
 */
export default async function GroupMaterialsPage({ params }: PageProps<"/groups/[id]/materials">) {
  const { id } = await params;
  const { supabase, workspace, t, can } = await requireAccess("/groups/[id]/materials");
  const { data: group } = await supabase.from("groups").select("id, name").eq("id", id).eq("center_id", workspace.centerId).maybeSingle();
  if (!group) notFound();
  const edit = can("author");
  const [units, others, progress] = await Promise.all([
    supabase.from("learning_units").select("id, title, note, published_at, learning_materials(id, kind, title, position, file_path, file_name, url, body, library_item_id)")
      .eq("group_id", id).order("position").order("position", { referencedTable: "learning_materials" }),
    edit ? supabase.from("groups").select("id, name").eq("center_id", workspace.centerId).eq("status", "active").neq("id", id).order("name") : Promise.resolve({ data: null }),
    supabase.rpc("group_material_progress", { p_group: id }),
  ]);
  const list = units.data ?? [];
  const done = progress.data as unknown as Done | null;
  const paths = list.flatMap((u) => u.learning_materials.flatMap((m) => (m.file_path ? [m.file_path] : [])));
  const { data: signed } = paths.length ? await supabase.storage.from(MATERIALS_BUCKET).createSignedUrls([...new Set(paths)], 3600) : { data: [] };
  const fileUrl = new Map((signed ?? []).filter((s) => s.signedUrl && !s.error).map((s) => [s.path, s.signedUrl]));

  return (
    <div className="space-y-5">
      <Link href={`/groups/${id}`} className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {group.name}</Link>
      <PageHeader eyebrow={group.name} title={t("Materials")}
        description={t("Topics with files, links, texts and library items. Students of this group see the published ones and mark what they have done.")}
        actions={edit ? <NewUnit groupId={id} /> : undefined} />

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {list.length === 0 && <Card><EmptyState icon={FolderOpen} title={t("No materials yet")} description={t("The group's mentor or the academic manager adds topics here.")} /></Card>}
          {list.map((u, i) => {
            const items = u.learning_materials;
            const finished = (done?.students ?? []).filter((s) => items.length > 0 && (s.units[u.id] ?? 0) >= items.length).length;
            return (
              <Card key={u.id} className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 px-5 py-4">
                  <div className="min-w-0">
                    <h2 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">{u.title}
                      {u.published_at ? <Badge tone="green">{t("Published")}</Badge> : <Badge>{t("Draft")}</Badge>}</h2>
                    {u.note && <p className="mt-1 whitespace-pre-line text-[12.5px] text-muted-foreground">{u.note}</p>}
                    {u.published_at && done && done.students.length > 0 && (
                      <p className="mt-1 text-[12px] text-[#3B4A42]">{t("{a} of {b} students finished", { a: finished, b: done.students.length })}</p>
                    )}
                  </div>
                  {edit && <UnitActions groupId={id} groups={others.data ?? []} first={i === 0} last={i === list.length - 1}
                    unit={{ id: u.id, title: u.title, note: u.note, published: !!u.published_at }} />}
                </div>
                <ul className="divide-y divide-border/50">
                  {items.map((m, j) => {
                    const href = m.kind === "file" ? fileUrl.get(m.file_path) : m.kind === "link" ? m.url : m.kind === "library" ? `/homework/library/${m.library_item_id}` : null;
                    return (
                      <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                        <MaterialIcon kind={m.kind} path={m.file_path} />
                        <span className="min-w-0 flex-1 text-[13px]">
                          {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">{m.title}</a>
                            : m.kind === "note" ? <details><summary className="cursor-pointer font-medium">{m.title}</summary><p className="mt-1.5 whitespace-pre-line text-[12.5px] text-[#3B4A42]">{m.body}</p></details>
                            : <span className="font-medium">{m.title}</span>}
                          {m.kind === "file" && !href && <span className="block text-[11.5px] text-[#B4483D]">{t("The file could not be loaded. Refresh the page.")}</span>}
                        </span>
                        {edit && <MaterialActions groupId={id} m={m} first={j === 0} last={j === items.length - 1} />}
                      </li>
                    );
                  })}
                  {items.length === 0 && <li className="px-5 py-3 text-[12.5px] text-muted-foreground">{t("Nothing in this topic yet.")}</li>}
                </ul>
                {edit && <div className="border-t border-border/60 bg-[#F7F0EA] px-5 py-3"><AddMaterial centerId={workspace.centerId} groupId={id} unitId={u.id} /></div>}
              </Card>
            );
          })}
        </div>

        <Card className="h-fit overflow-hidden">
          <h2 className="border-b border-border/60 px-5 py-4 text-[15px] font-semibold">{t("Who has done what")}</h2>
          {!done || done.total === 0 || done.students.length === 0 ? <p className="px-5 py-4 text-[12.5px] text-muted-foreground">{t("Appears once a topic is published and the group has students.")}</p> : (
            <ul className="divide-y divide-border/50">
              {done.students.map((s) => (
                <li key={s.id} className="px-5 py-3">
                  <div className="mb-1.5 flex justify-between gap-2 text-[12.5px]"><Link href={`/students/${s.id}`} className="truncate font-medium hover:underline">{s.name}</Link>
                    <span className="tabular-nums text-muted-foreground">{s.done}/{done.total}</span></div>
                  <Progress value={Math.round((100 * s.done) / done.total)} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
