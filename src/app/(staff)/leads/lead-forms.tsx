"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, Plus } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, cn, formatUZS, inputClass } from "@/components/ui/primitives";
import { FormDialog, FormError } from "@/components/workspace/form-dialog";
import { useT } from "@/i18n/client";
import { addLeadNote, bookTrial, convertLead, createLead, moveLead } from "./actions";
import { LOST_REASONS, SOURCES, STAGE_LABEL } from "./labels";
import { keepOnError } from "@/lib/forms";

type Option = { id: string; name: string };
export type GroupChoice = { id: string; name: string; courseName: string; fee: number; seatsLeft: number | null };
export type LessonChoice = { id: string; label: string };

const textarea = "min-h-[76px] w-full rounded-[10px] border border-border/80 bg-[#FCF8F4] px-3 py-2 text-[13px] text-[#17211D] placeholder:text-muted-foreground/60 focus:border-[#12392B]/35 focus:outline-none focus:ring-2 focus:ring-[#12392B]/10";

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonPrimary}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />} {label}
    </button>
  );
}

// ------------------------------------------------------------------ new lead
export function NewLead({ courses, branches }: { courses: Option[]; branches: Option[] }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const t = useT();
  return (
    <>
      <button type="button" className={buttonPrimary} onClick={() => { setKey((k) => k + 1); setOpen(true); }}>
        <Plus className="h-4 w-4" /> {t("New lead")}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("New lead")}
        description={t("Someone asked about a course. Write down who, how they found you and when to call back.")}>
        <NewLeadForm key={key} courses={courses} branches={branches} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function NewLeadForm({ courses, branches, onClose }: { courses: Option[]; branches: Option[]; onClose: () => void }) {
  const [state, action] = useActionState(createLead, undefined);
  const t = useT();
  // Controlled, so a refused save (e.g. a duplicate phone) keeps what was typed.
  const [v, setV] = useState({ full_name: "", phone: "", contact_name: "", source: "instagram", source_note: "",
    course_id: "", level: "", branch_id: "", next_follow_up_on: "", note: "" });
  const bind = (k: keyof typeof v) => ({
    name: k, value: v[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value })),
  });
  if (state?.ok) {
    return (
      <div className="py-2 text-center">
        <p className="text-[15px] font-semibold">{t("Lead saved")}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-[11px] px-4 text-[13px] text-[#3B4A42] hover:bg-[#EFE6DF]">{t("Done")}</button>
          {state.id && <Link href={`/leads/${state.id}`} className={buttonPrimary}>{t("Open lead")}</Link>}
        </div>
      </div>
    );
  }
  const duplicate = !!state?.error && /phone number/.test(state.error);
  return (
    <form action={action} onReset={keepOnError(state)}>
      <FormError message={state?.error ? t(state.error) : undefined} />
      {duplicate && (
        <div className="-mt-2 mb-4 flex flex-wrap items-center gap-3 text-[12.5px]">
          {state?.link && <Link href={state.link} className="font-medium text-[#12392B] underline">{t("Open the existing lead")}</Link>}
          <label className="flex items-center gap-2"><input type="checkbox" name="allow_duplicate" /> {t("Save anyway (for example, a second child)")}</label>
        </div>
      )}
      <div className="space-y-4">
        <FieldLabel label={t("Learner's name")}><input {...bind("full_name")} autoFocus required minLength={2} placeholder="Bekzod Karimov" className={inputClass} /></FieldLabel>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldLabel label={t("Phone")}><input {...bind("phone")} type="tel" placeholder="+998 90 000 00 00" className={inputClass} /></FieldLabel>
          <FieldLabel label={t("Who called")} hint={t("Parent's name, if a parent asked")}><input {...bind("contact_name")} placeholder="Karim Karimov" className={inputClass} /></FieldLabel>
          <FieldLabel label={t("Source")}>
            <select {...bind("source")} className={inputClass}>
              {SOURCES.map((s) => <option key={s.value} value={s.value}>{t(s.label)}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label={t("Source details")} hint={t("Optional")}><input {...bind("source_note")} placeholder={t("e.g. referred by Aziza's mother")} className={inputClass} /></FieldLabel>
          <FieldLabel label={t("Course")} hint={t("Optional")}>
            <select {...bind("course_id")} className={inputClass}>
              <option value="">—</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label={t("Level")} hint={t("Optional")}><input {...bind("level")} placeholder="B1, IELTS 6.0…" className={inputClass} /></FieldLabel>
          {branches.length > 1 && (
            <FieldLabel label={t("Branch")}>
              <select {...bind("branch_id")} className={inputClass}>
                <option value="">—</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </FieldLabel>
          )}
          <FieldLabel label={t("Call back on")}><input {...bind("next_follow_up_on")} type="date" className={inputClass} /></FieldLabel>
        </div>
        <FieldLabel label={t("Note")} hint={t("Optional")}><textarea {...bind("note")} className={textarea} placeholder={t("What they asked about, good times to call")} /></FieldLabel>
      </div>
      <div className="mt-6 flex justify-end gap-2 border-t border-border/60 pt-4">
        <button type="button" onClick={onClose} className="h-10 rounded-[11px] px-4 text-[13px] text-[#3B4A42] hover:bg-[#EFE6DF]">{t("Cancel")}</button>
        <Submit label={t("Save lead")} />
      </div>
    </form>
  );
}

// ----------------------------------------------------------- lead card forms
export function AddNote({ leadId }: { leadId: string }) {
  const t = useT();
  const [state, action] = useActionState(addLeadNote, undefined);
  const [key, setKey] = useState(0);
  const [last, setLast] = useState(state);
  if (state !== last) { setLast(state); if (state?.ok) setKey((k) => k + 1); }
  return (
    <form action={action} onReset={keepOnError(state)} key={key} className="space-y-3">
      <input type="hidden" name="lead_id" value={leadId} />
      <FormError message={state?.error ? t(state.error) : undefined} />
      <textarea name="note" required className={textarea} placeholder={t("Called, they want evening classes…")} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FieldLabel label={t("Next call")} className="w-44"><input name="next_follow_up_on" type="date" className={inputClass} /></FieldLabel>
        <Submit label={t("Save note")} />
      </div>
    </form>
  );
}

export function MoveStage({ leadId, stage, hasTrial }: { leadId: string; stage: string; hasTrial: boolean }) {
  const t = useT();
  const stages = (["new", "contacted", "trial_booked", "trial_attended"] as const).filter((s) => s !== stage);
  // Default to the next stage forward (never backwards: going back to new or contacted drops the booked trial).
  const forward = stage === "new" ? "contacted" : stage === "contacted" ? (hasTrial ? "trial_booked" : "") : stage === "trial_booked" ? "trial_attended" : "";
  return (
    <FormDialog subtle trigger={stage === "lost" ? t("Reopen") : t("Change stage")} title={stage === "lost" ? t("Reopen lead") : t("Change stage")} submitLabel={t("Save")} action={moveLead} width="max-w-[480px]">
      <input type="hidden" name="lead_id" value={leadId} />
      <FieldLabel label={t("Stage")}>
        <select name="stage" required className={inputClass} defaultValue={forward}>
          <option value="" disabled>{t("Choose a stage")}</option>
          {stages.map((s) => (
            <option key={s} value={s} disabled={!hasTrial && (s === "trial_booked" || s === "trial_attended")}>
              {t(STAGE_LABEL[s])}{!hasTrial && s.startsWith("trial") ? ` (${t("book a trial first")})` : ""}
            </option>
          ))}
        </select>
      </FieldLabel>
      <FieldLabel label={t("Next call")} hint={t("Optional")}><input name="next_follow_up_on" type="date" className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Note")} hint={t("Optional")}><textarea name="note" className={textarea} /></FieldLabel>
    </FormDialog>
  );
}

export function MarkLost({ leadId }: { leadId: string }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={t("Mark lost")} title={t("Mark lead as lost")} description={t("The reason goes into the losses report. You can reopen the lead later.")}
      submitLabel={t("Mark lost")} action={moveLead} width="max-w-[480px]">
      <input type="hidden" name="lead_id" value={leadId} />
      <input type="hidden" name="stage" value="lost" />
      <FieldLabel label={t("Reason")}>
        <select name="lost_reason" required defaultValue="" className={inputClass}>
          <option value="" disabled>{t("Choose a reason")}</option>
          {LOST_REASONS.map((r) => <option key={r.value} value={r.value}>{t(r.label)}</option>)}
        </select>
      </FieldLabel>
      <FieldLabel label={t("Note")} hint={t("Optional")}><textarea name="note" className={textarea} placeholder={t("e.g. went to another centre closer to home")} /></FieldLabel>
    </FormDialog>
  );
}

export function BookTrial({ leadId, lessons, rebook }: { leadId: string; lessons: LessonChoice[]; rebook: boolean }) {
  const t = useT();
  return (
    <FormDialog subtle trigger={rebook ? t("Change trial") : t("Book trial")} title={t("Book a trial lesson")}
      description={t("The lead joins one lesson of a running group. Mark them as attended on this card afterwards.")}
      submitLabel={t("Book trial")} action={bookTrial} width="max-w-[520px]">
      <input type="hidden" name="lead_id" value={leadId} />
      {lessons.length === 0 ? (
        <p className="rounded-[10px] bg-[#FBEEDC] px-3 py-2.5 text-[12.5px] text-[#9A5B1E]">{t("No lessons are scheduled in the next three weeks.")}</p>
      ) : (
        <FieldLabel label={t("Lesson")}>
          <select name="lesson_id" required defaultValue="" className={inputClass}>
            <option value="" disabled>{t("Choose a lesson")}</option>
            {lessons.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </FieldLabel>
      )}
    </FormDialog>
  );
}

export function ConvertLead({ leadId, groups, imported, hasContact, today }: {
  leadId: string; groups: GroupChoice[]; imported: boolean; hasContact: boolean; today: string;
}) {
  const t = useT();
  const [groupId, setGroupId] = useState("");
  const [fee, setFee] = useState("");
  const [discount, setDiscount] = useState("0");
  const group = groups.find((g) => g.id === groupId);
  const base = Number(fee.replace(/[\s,.]/g, "")) || group?.fee || 0;
  const monthly = Math.round((base * (100 - (Number(discount.replace(",", ".")) || 0))) / 100);
  return (
    <FormDialog trigger={t("Enrol in a group")} title={t("Enrol in a group")}
      description={t("Creates the student and parent, adds them to the group and issues the first invoice, the same as Add student.")}
      submitLabel={t("Enrol")} action={convertLead} width="max-w-[560px]">
      <input type="hidden" name="lead_id" value={leadId} />
      <FieldLabel label={t("Group")}>
        <select name="group_id" required value={groupId} onChange={(e) => setGroupId(e.target.value)} className={inputClass}>
          <option value="" disabled>{t("Choose a group.")}</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id} disabled={g.seatsLeft === 0}>
              {g.name} · {g.courseName}{g.seatsLeft === 0 ? ` · ${t("full")}` : g.seatsLeft != null ? ` · ${t("{n} seats left", { n: g.seatsLeft })}` : ""}
            </option>
          ))}
        </select>
      </FieldLabel>
      <div className="grid gap-4 sm:grid-cols-3">
        <FieldLabel label={t("Monthly fee (UZS)")}>
          <input name="monthly_fee" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} placeholder={group ? String(group.fee) : ""} className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Discount %")}><input name="discount_percent" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Due day")}><input name="due_day" type="number" min={1} max={28} defaultValue={5} className={inputClass} /></FieldLabel>
      </div>
      {imported && <FieldLabel label={t("Start date")}><input name="start_date" type="date" defaultValue={today} className={inputClass} /></FieldLabel>}
      {hasContact && !imported && (
        <FieldLabel label={t("Relationship")}>
          <select name="parent_relationship" defaultValue="mother" className={inputClass}>
            {["mother", "father", "guardian", "other"].map((r) => <option key={r} value={r}>{t(r[0].toUpperCase() + r.slice(1))}</option>)}
          </select>
        </FieldLabel>
      )}
      {group && <p className={cn("rounded-[10px] bg-[#E7EFE4] px-3 py-2.5 text-[12.5px] text-[#3F6B4A]")}>{t("Monthly: {amount}", { amount: formatUZS(monthly) })}</p>}
    </FormDialog>
  );
}
