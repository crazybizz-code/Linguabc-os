import { getStaffContext } from "@/lib/auth/current";
import { buildSheets, DATASETS, DATASET_TITLES, isDataset, type Dataset } from "@/lib/export/datasets";
import { writeXlsx } from "@/lib/export/xlsx";

export const maxDuration = 60;

/**
 * GET /api/export/<dataset> → one .xlsx sheet (owner or admin).
 * GET /api/export/all       → every sheet in one workbook (owner only): the
 * centre's full copy of its data, for its own records or for leaving.
 * Queries run as the signed-in user, so RLS limits what comes back.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/export/[dataset]">) {
  const { dataset } = await ctx.params;
  const { supabase, workspace, t } = await getStaffContext();
  const role = workspace.role;
  if (dataset === "all" && role !== "owner") {
    return new Response("Only the owner can download the full copy of the centre's data.", { status: 403 });
  }
  if (!(role === "owner" || role === "admin")) {
    return new Response("Only the owner or an administrator can download centre data.", { status: 403 });
  }
  if (dataset !== "all" && !isDataset(dataset)) return new Response("Unknown export.", { status: 404 });
  const which: Dataset[] = dataset === "all" ? [...DATASETS] : [dataset as Dataset];

  const { data: centre } = await supabase.from("centers").select("slug, timezone").eq("id", workspace.centerId).single();
  const tz = centre?.timezone ?? "Asia/Tashkent";
  try {
    const sheets = await buildSheets(supabase, workspace.centerId, tz, which, (d) => t(DATASET_TITLES[d]));
    const file = writeXlsx(sheets.map((sh) => ({ ...sh, header: sh.header.map((h) => t(h)) })));
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    const name = `jamy-${centre?.slug ?? "centre"}-${dataset}-${day}.xlsx`;
    return new Response(new Uint8Array(file), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${name}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("export failed", dataset, e);
    return new Response("The export failed. Try again, or download one area at a time.", { status: 500 });
  }
}
