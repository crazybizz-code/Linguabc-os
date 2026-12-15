import "server-only";
import { generateJson, type Part, type Usage } from "@/lib/ai/gemini";
import { rubricFor } from "./rubrics.ts";
import { outputSchema, systemPrompt, writingUserText } from "./prompts.ts";
import { wordCount } from "./scoring.ts";
import {
  buildSpeaking, buildWriting, type Assessment, type AssessmentMode, type RawOutput, type SpeakingPartInput, type Visual, type WritingTaskInput,
} from "./core.ts";

/**
 * The one assessment engine for Writing and Speaking. Manual requests (a
 * teacher presses "Draft with AI") and automatic runs (a job when work is
 * submitted) both call assessWriting / assessSpeaking; only `mode` differs and
 * it is recorded in the result.
 *
 * Each model call goes through `meter`, which the caller ties to the
 * database's AI limits (claim_ai_request / finish_ai_request), so both
 * workflows count against the same per-user and per-centre limits.
 */
export type Meter = {
  start(): Promise<void>;
  finish(usage: Usage | null, ok: boolean): Promise<void>;
};

async function metered<T>(meter: Meter, run: () => Promise<{ data: T; usage: Usage }>): Promise<{ data: T; usage: Usage }> {
  await meter.start();
  try {
    const r = await run();
    await meter.finish(r.usage, true);
    return r;
  } catch (e) {
    await meter.finish(null, false);
    throw e;
  }
}

/** Writing Task 1 (Academic or General Training) and/or Task 2. Each task is assessed independently, then combined. */
export async function assessWriting(input: { level?: string | null; visual?: Visual | null; tasks: WritingTaskInput[] }, opts: { mode: AssessmentMode; meter: Meter }): Promise<Assessment> {
  const outputs: RawOutput[] = [];
  let model = "";
  for (const t of input.tasks) {
    const rubric = rubricFor(t.task);
    const parts: Part[] = [{ text: writingUserText({
      level: input.level, visual: t.task === "writing_academic_t1" ? input.visual?.text : null,
      tasks: [{ task: t.task, prompt: t.prompt, answer: t.answer, words: wordCount(t.answer) }],
    }) }];
    // a chart or diagram image goes to the model with Academic Task 1
    if (t.task === "writing_academic_t1" && input.visual?.image) parts.push({ inlineData: input.visual.image });
    const { data, usage } = await metered(opts.meter, () => generateJson<RawOutput>(parts, outputSchema(rubric, { tasks: 1 }), {
      system: systemPrompt(rubric, { hasAudio: false }), temperature: 0.2, maxOutput: 1800, reasoningBudget: 2048,
    }));
    outputs.push(data);
    model = usage.model || model;
  }
  return buildWriting({ tasks: input.tasks, visual: input.visual, mode: opts.mode, model, outputs });
}

/** Speaking Parts 1–3 from the recordings. Pronunciation is judged from the audio only. */
export async function assessSpeaking(input: { level?: string | null; parts: SpeakingPartInput[] }, opts: { mode: AssessmentMode; meter: Meter }): Promise<Assessment> {
  const rubric = rubricFor("speaking_p1");
  const hasAudio = input.parts.length > 0 && input.parts.every((p) => p.audio != null);
  const parts: Part[] = [
    { text: input.level ? `Course level: ${input.level}` : "Speaking practice." },
    ...input.parts.flatMap((p, n) => [
      { text: `Recording ${n + 1} — ${p.task.replace("speaking_p", "Part ")}. Question: ${p.prompt.slice(0, 2000)}\nThe student's recording follows.` } as Part,
      ...(p.audio ? [{ inlineData: p.audio } as Part] : [{ text: "(No recording for this part.)" } as Part]),
    ]),
  ];
  const { data, usage } = await metered(opts.meter, () => generateJson<RawOutput>(parts, outputSchema(rubric, { tasks: 1 }), {
    system: systemPrompt(rubric, { hasAudio }), temperature: 0.2, maxOutput: 3000, reasoningBudget: 2048,
  }));
  return buildSpeaking({ parts: input.parts, mode: opts.mode, model: usage.model, output: data });
}
