import Link from "next/link";
import { CheckCircle2, ChevronRight, FolderOpen } from "lucide-react";
import { getPortalContext } from "@/lib/portal/context";
import { PortalCard } from "@/components/portal/cards";
import { MaterialIcon } from "@/components/learning/icon";

export const metadata = { title: "Materials" };

/** Published topics of the student's current groups (RLS decides which), with what they have done. */
export default async function StudentMaterialsPage() {
  const { supabase, workspace, t, children } = await getPortalContext("student");
  const me = children[0];
  const [{ data: units }, { data: progress }] = await Promise.all([
    supabase.from("learning_units").select("id, title, note, groups(name), learning_materials(id, kind, title, position, file_path)")
      .eq("center_id", workspace.centerId).order("group_id").order("position").order("position", { referencedTable: "learning_materials" }),
    me ? supabase.from("learning_progress").select("material_id").eq("student_id", me.id) : Promise.resolve({ data: [] }),
  ]);
  const done = new Set((progress ?? []).map((p) => p.material_id));
  const several = new Set((units ?? []).map((u) => u.groups?.name)).size > 1;
  if (!units?.length) return <PortalCard icon={FolderOpen} title={t("Materials")}><p className="text-[13px] text-muted-foreground">{t("No materials yet. They appear here when your mentor publishes a topic.")}</p></PortalCard>;
  return units.map((u) => {
    const n = u.learning_materials.filter((m) => done.has(m.id)).length;
    return (
      <PortalCard key={u.id} icon={FolderOpen} title={several ? `${u.groups?.name} · ${u.title}` : u.title}
        action={<span className="text-[12px] tabular-nums text-muted-foreground">{n}/{u.learning_materials.length}</span>}>
        {u.note && <p className="mb-2 whitespace-pre-line text-[12.5px] text-[#3B4A42]">{u.note}</p>}
        <ul className="divide-y divide-border/60">
          {u.learning_materials.map((m) => (
            <li key={m.id}>
              <Link href={`/student/materials/${m.id}`} className="flex items-center gap-3 py-2.5">
                <MaterialIcon kind={m.kind} path={m.file_path} />
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{m.title}</span>
                {done.has(m.id) ? <CheckCircle2 aria-label={t("Done")} className="h-4 w-4 shrink-0 text-[#3F6B4A]" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
              </Link>
            </li>
          ))}
        </ul>
      </PortalCard>
    );
  });
}
