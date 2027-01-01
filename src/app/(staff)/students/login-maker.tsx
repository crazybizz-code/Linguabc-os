"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/ui/primitives";
import { FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { PER_REQUEST, type MadeLogin } from "@/lib/auth/logins";
import { Credential } from "./credential";
import { makeStudentLogins, shownStudentLogins } from "./login-actions";

export type LoginStudent = { id: string; name: string; group: string | null };
type Part = { request: string; ids: string[] };
const PROBLEM = {
  has_login: "Already has a login. Only the owner can make another temporary password.",
  busy: "Being made in another window. Try again in a minute.",
  failed: "Not made. Try again.",
};

const newRequest = () => {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
};

/**
 * Makes logins for the chosen students, ten at a time, and shows each
 * temporary password once, in this page only. A part whose answer was lost is
 * sent again with the same key, so nobody gets two accounts.
 * all: everybody is chosen (after an import); single: one button, one student.
 */
export function LoginMaker({ students, site, all = false, single = false }: { students: LoginStudent[]; site: string; all?: boolean; single?: boolean }) {
  const t = useT(), router = useRouter();
  const [list] = useState(students);   // the page may be drawn again underneath: what is on the screen stays
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(all || single ? students.map((s) => s.id) : []));
  const [group, setGroup] = useState("");
  const [made, setMade] = useState<Map<string, MadeLogin>>(new Map());
  const [copied, setCopied] = useState<Set<string>>(new Set());
  const [left, setLeft] = useState<Part[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const stop = useRef(false);

  const ready = [...made.values()].filter((m) => "password" in m).length;
  const open = ready - copied.size;
  const leave = t("{n} passwords are not copied. They can't be shown again. Leave them?", { n: open });
  useEffect(() => {
    if (!open && !running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    // a link inside Jamy changes the page without the browser asking
    const ask = (e: MouseEvent) => {
      if (!(e.target as Element).closest?.("a[href], [data-leaves]") || window.confirm(leave)) return;
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", ask, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", ask, true); };
  }, [open, running, leave]);
  useEffect(() => { stop.current = false; return () => { stop.current = true; }; }, []);

  const groups = useMemo(() => [...new Set(list.map((s) => s.group ?? "—"))].sort(), [list]);
  const shown = group ? list.filter((s) => (s.group ?? "—") === group) : list;

  const run = async (parts: Part[]) => {
    setRunning(true); setError(undefined);
    let todo = parts;
    while (todo.length && !stop.current) {
      const [part, ...rest] = todo;
      let answer: Awaited<ReturnType<typeof makeStudentLogins>>;
      try { answer = await makeStudentLogins(part.request, part.ids); }
      catch { answer = { error: "The connection was lost. Press Continue: nobody gets two logins." }; }
      if (stop.current) return;
      if ("error" in answer) { setError(answer.error); break; }
      const got = answer.made;
      setMade((m) => new Map([...m, ...got.map((x) => [x.id, x] as const)]));
      const seen = got.filter((x) => "password" in x).map((x) => x.id);
      if (seen.length) await shownStudentLogins(part.request, seen).catch(() => false);
      const failed = got.filter((x) => "problem" in x && x.problem === "failed").map((x) => x.id);
      todo = rest;
      if (failed.length) retry.current = [...retry.current, { request: part.request, ids: failed }];
    }
    setLeft(todo); setRunning(false);
  };
  const retry = useRef<Part[]>([]);
  const [again, setAgain] = useState(0);
  const start = () => {
    const ids = list.filter((s) => chosen.has(s.id)).map((s) => s.id), parts: Part[] = [];
    for (let i = 0; i < ids.length; i += PER_REQUEST) parts.push({ request: newRequest(), ids: ids.slice(i, i + PER_REQUEST) });
    retry.current = [];
    void run(parts).then(() => setAgain(retry.current.length));
  };
  const goOn = () => {
    const parts = [...left, ...retry.current];
    retry.current = [];
    void run(parts).then(() => setAgain(retry.current.length));
  };

  const started = made.size > 0 || running || left.length > 0;
  if (!started) {
    if (single) return (
      <div>
        <FormError message={error && t(error)} />
        <button type="button" onClick={start} className={`${buttonPrimary} h-9 text-[12.5px]`}><KeyRound className="h-4 w-4" strokeWidth={1.8} /> {t("Make a login")}</button>
      </div>
    );
    return (
      <div>
        <FormError message={error && t(error)} />
        <p className="max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground">{t("Jamy makes a login and a temporary password for each student. No email or phone number is needed. You see each password once: send it to the student in a private Telegram chat. They choose their own password the first time.")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {groups.length > 1 && (
            <select aria-label={t("Group")} className={`${inputClass} !w-auto max-w-full`} value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">{t("All groups")}</option>
              {groups.map((g) => <option key={g} value={g}>{g === "—" ? t("Without a group") : g}</option>)}
            </select>
          )}
          <button type="button" className={buttonSecondary} onClick={() => setChosen((c) => shown.every((s) => c.has(s.id)) ? new Set([...c].filter((id) => !shown.some((s) => s.id === id))) : new Set([...c, ...shown.map((s) => s.id)]))}>
            {shown.every((s) => chosen.has(s.id)) ? t("Choose none") : t("Choose all {n}", { n: shown.length })}
          </button>
          <button type="button" disabled={!chosen.size} className={buttonPrimary} onClick={start}><KeyRound className="h-4 w-4" strokeWidth={1.8} /> {t("Make {n} logins", { n: chosen.size })}</button>
        </div>
        <ul className="mt-4 max-h-[60vh] divide-y divide-border/50 overflow-y-auto rounded-[12px] border border-border/60">
          {shown.map((s) => (
            <li key={s.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-[13px] hover:bg-white/60">
                <input type="checkbox" checked={chosen.has(s.id)} onChange={(e) => setChosen((c) => { const n = new Set(c); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n; })} />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="shrink-0 text-[12px] text-muted-foreground">{s.group ?? ""}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className={single ? "w-[380px] max-w-full" : ""}>
      <FormError message={error && t(error)} />
      <div role="status" className="mb-3 rounded-[10px] bg-[#FBEEDC] px-3 py-2.5 text-[12.5px] leading-relaxed text-[#7A4A17]">
        {!single && <p className="font-medium">{t("{done} of {n} logins are ready", { done: ready, n: chosen.size })}{running && <Loader2 className="ml-2 inline h-3.5 w-3.5 animate-spin" />}</p>}
        <p>{t("These passwords are shown only now. Copy each one before you leave this page, and send it only to that student or their parent.")}</p>
      </div>
      <div className={single ? "" : "grid gap-2 lg:grid-cols-2"}>
        {list.filter((s) => made.has(s.id)).map((s) => {
          const m = made.get(s.id)!;
          return "password" in m
            ? <Credential key={m.id} name={s.name} group={s.group} login={m.login} password={m.password} site={site} onCopied={() => setCopied((c) => new Set([...c, m.id]))} />
            : <div key={m.id} className="rounded-[12px] border border-[#F0C9C2] bg-[#FBEDEA] p-3 text-[12.5px]"><b>{s.name}</b><p className="text-[#8F3B32]">{t(PROBLEM[m.problem])}</p></div>;
        })}
      </div>
      {single && running && <Loader2 className="h-5 w-5 animate-spin text-[#12392B]" />}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!running && left.length + again > 0 && <button type="button" className={buttonPrimary} onClick={goOn}>{t("Continue")}</button>}
        {!running && <button type="button" className={buttonSecondary} onClick={() => { if (!open || window.confirm(leave)) { setMade(new Map()); setCopied(new Set()); setLeft([]); setAgain(0); setChosen(new Set()); router.refresh(); } }}>{t("Done")}</button>}
        {!single && ready > 0 && <span className="text-[12px] text-muted-foreground">{t("{n} copied", { n: copied.size })}</span>}
      </div>
    </div>
  );
}
