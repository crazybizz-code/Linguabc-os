"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { FieldLabel } from "@/components/ui/dialog";
import { Card, Progress, buttonPrimary, cn, inputClass } from "@/components/ui/primitives";
import { finishLeadTest, submitLeadForm, type FormError } from "./actions";
import { fill, type FormCopy } from "./copy";

type Question = { id: number; prompt: string; options: string[] };

export function LeadForm({ slug, centre, source, questions, copy: c }: {
  slug: string; centre: string; source: string; questions: Question[]; copy: FormCopy;
}) {
  const [pending, start] = useTransition();
  const [v, setV] = useState({ name: "", phone: "+998 ", comment: "", website: "" });
  const [entry, setEntry] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ correct: number; total: number; level: string } | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  const bind = (k: keyof typeof v) => ({
    name: k, value: v[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((s) => ({ ...s, [k]: e.target.value })),
  });

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const digits = v.phone.replace(/\D/g, "");
    if (v.name.trim().length < 2) return setError("name");
    if (digits.startsWith("998") ? digits.length !== 12 : digits.length < 9) return setError("phone");
    start(async () => {
      const r = await submitLeadForm({ slug, source, ...v }).catch(() => ({ error: "other" as const }));
      if ("error" in r) setError(r.error);
      else setEntry(r.entry);
    });
  };

  const finish = (all: Record<string, number>) => {
    if (!entry) return;
    setError(null);
    start(async () => {
      const r = await finishLeadTest(entry, all).catch(() => ({ error: "other" as const }));
      if ("error" in r) setError(r.error);
      else setResult(r);
    });
  };

  const answer = (choice: number | null) => {
    const next = { ...answers };
    if (choice === null) delete next[questions[step].id];
    else next[questions[step].id] = choice;
    setAnswers(next);
    setStep(step + 1);
    if (step + 1 === questions.length) finish(next);
  };

  const problem = error && <p role="alert" className="mb-4 rounded-[10px] bg-[#F7E3DF] px-3 py-2.5 text-[13px] text-[#8E342B]">{c.errors[error]}</p>;

  if (result) {
    return (
      <Card className="p-6 text-center">
        <p className="text-[13px] text-muted-foreground">{c.resultTitle}</p>
        <p className="mt-2 text-[44px] font-semibold leading-none tracking-[-0.03em] text-[#12392B]">{result.level === "A0" ? c.below : result.level}</p>
        <p className="mt-3 text-[14px] text-[#3B4A42]">{fill(c.score, result)}</p>
        <p className="mt-5 text-[13px] leading-relaxed text-muted-foreground">{c.resultNote}</p>
        <p className="mt-5 border-t border-border/60 pt-5 text-[14px] font-medium text-[#17211D]">{c.sent}</p>
      </Card>
    );
  }

  if (entry && questions.length === 0) {
    return (
      <Card className="p-6 text-center">
        <CheckCircle2 className="mx-auto h-9 w-9 text-[#12392B]" strokeWidth={1.6} />
        <p className="mt-4 text-[15px] font-medium text-[#17211D]">{c.sent}</p>
      </Card>
    );
  }

  if (entry && step >= questions.length) {
    return (
      <Card className="p-6 text-center">
        {problem}
        {pending && <p role="status" className="flex items-center justify-center gap-2 text-[14px]"><Loader2 className="h-4 w-4 animate-spin" /> {c.marking}</p>}
        {!pending && error === "other" && <button type="button" className={buttonPrimary} onClick={() => finish(answers)}>{c.retry}</button>}
      </Card>
    );
  }

  if (entry) {
    const q = questions[step];
    return (
      <Card className="p-6">
        <p className="mb-2 text-[12.5px] text-muted-foreground">{fill(c.progress, { n: step + 1, total: questions.length })}</p>
        <Progress value={((step + 1) / questions.length) * 100} />
        <p className="mt-6 text-[12.5px] text-muted-foreground">{c.choose}</p>
        <p lang="en" className="mt-1.5 text-[19px] font-semibold leading-snug tracking-[-0.01em] text-[#17211D]">{q.prompt.replace("___", "______")}</p>
        <div key={q.id} className="mt-5 space-y-2.5">
          {q.options.map((o, i) => (
            <button key={o} type="button" lang="en" onClick={() => answer(i)}
              className={cn("block w-full rounded-[12px] border px-4 py-3 text-left text-[15px] text-[#17211D] hover:border-[#12392B]/50 hover:bg-white",
                answers[q.id] === i ? "border-[#12392B] bg-white" : "border-border/80 bg-[#FCF8F4]")}>{o}</button>
          ))}
        </div>
        <div className="mt-5 flex items-center justify-between text-[13.5px]">
          <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)} className="py-2 text-[#3B4A42] hover:underline disabled:invisible">{c.back}</button>
          <button type="button" onClick={() => answer(null)} className="py-2 text-[#3B4A42] hover:underline">{c.unsure}</button>
        </div>
      </Card>
    );
  }

  return (
    <>
      <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-[#17211D]">{c.title}</h1>
      <p className="mt-3 text-[14.5px] leading-relaxed text-[#3B4A42]">{questions.length ? c.introTest : c.intro}</p>
      <Card className="mt-6 p-6">
        <form onSubmit={send} noValidate>
          {problem}
          <div className="space-y-4">
            <FieldLabel label={c.name}><input {...bind("name")} autoComplete="name" maxLength={100} className={cn(inputClass, "text-[16px]")} /></FieldLabel>
            <FieldLabel label={c.phone}><input {...bind("phone")} type="tel" inputMode="tel" autoComplete="tel" maxLength={30} className={cn(inputClass, "text-[16px]")} /></FieldLabel>
            <FieldLabel label={c.comment} hint={c.optional}><input {...bind("comment")} maxLength={500} className={cn(inputClass, "text-[16px]")} /></FieldLabel>
            <div aria-hidden="true" className="absolute left-[-9999px]"><input {...bind("website")} tabIndex={-1} autoComplete="off" /></div>
          </div>
          <button type="submit" disabled={pending} className={cn(buttonPrimary, "mt-6 w-full justify-center")}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />} {questions.length ? c.sendTest : c.send}
          </button>
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">{fill(c.consent, { centre })}</p>
        </form>
      </Card>
    </>
  );
}
