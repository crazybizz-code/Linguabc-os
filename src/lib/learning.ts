/** Learning materials and meeting links: rules shared by the browser, the server and the tests. The database checks them again (0084, 0085). */

export const MATERIALS_BUCKET = "learning-materials";
/** The bucket's own limit (0084). */
export const MAX_FILE_MB = 25;

/** Extension → type. The browser's own idea of a file's type is often empty or wrong (.docx, .m4a). */
export const FILE_TYPES: Record<string, { mime: string; view: "pdf" | "document" | "image" | "audio" }> = {
  pdf: { mime: "application/pdf", view: "pdf" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", view: "document" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", view: "document" },
  png: { mime: "image/png", view: "image" },
  jpg: { mime: "image/jpeg", view: "image" },
  webp: { mime: "image/webp", view: "image" },
  mp3: { mime: "audio/mpeg", view: "audio" },
  m4a: { mime: "audio/mp4", view: "audio" },
  ogg: { mime: "audio/ogg", view: "audio" },
  wav: { mime: "audio/wav", view: "audio" },
};
export const FILE_ACCEPT = [...Object.keys(FILE_TYPES), "jpeg"].map((e) => `.${e}`).join(",");

export function fileExt(name: string): string | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  const e = ext === "jpeg" ? "jpg" : ext;
  return Object.hasOwn(FILE_TYPES, e) ? e : null;
}
export const fileView = (path: string | null | undefined) => FILE_TYPES[fileExt(path ?? "") ?? ""]?.view ?? "document";

/**
 * The address in its normal form if it is https with a real host name, else
 * null. Never javascript:, http: or an address with a user name in it.
 * app.is_https_url makes the same decision in the database.
 */
export function httpsUrl(value: string): string | null {
  let u: URL;
  try { u = new URL(value.trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (!/^https:\/\//i.test(value.trim()) || !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(u.hostname)) return null;
  return u.href.length <= 2000 ? u.href : null;
}

/** The host to show beside a link, never an error for an odd address. */
export const hostOf = (url: string) => url.replace(/^https:\/\//i, "").split(/[/?#]/)[0];

export type LiveLink = { group_id: string; lesson_id: string | null; url: string | null };
/** The link in force for a lesson: its own setting if it has one (null: in the classroom), else the group's. */
export function linkFor(links: LiveLink[], lesson: { id: string; group_id: string }): string | null {
  const own = links.find((l) => l.lesson_id === lesson.id);
  if (own) return own.url;
  return links.find((l) => l.lesson_id === null && l.group_id === lesson.group_id)?.url ?? null;
}

/** Whether a student may join now. Only for the button: join_lesson decides. */
export function joinState(now: number, opensAt: string, endsAt: string): "early" | "open" | "over" {
  if (now < Date.parse(opensAt)) return "early";
  return now <= Date.parse(endsAt) ? "open" : "over";
}

/** Database messages are written for people; only the generic refusals need other words. */
export function explain(message: string): string {
  if (/forbidden|row-level security|permission/i.test(message)) return "You don't have permission to do that.";
  return message;
}
