// A stand-in for the OpenRouter chat API, for local end-to-end tests of the
// automatic assessment (point OPENROUTER_BASE_URL at it). It answers with a
// valid, deterministic IELTS-style result so the plumbing can be tested; it
// says NOTHING about marking quality. Never use it for calibration.
//
//   node tests/e2e/fake-ai.mjs [port]          (default 54399)
//
// Drafting (a schema with questions): turns MC:/OPEN: lines of an uploaded
// worksheet into questions.
// Behaviour: band 6.5 on every criterion for a written answer of 50+ words,
// band 5 below that; "off_topic" when the answer mentions plov; spoken
// answers get a fixed transcript. Every response reports model
// "fake/assessor" and a cost of $0.0012, so a run that used it is obvious.
//
// It also stands in for OpenRouter's public list of providers that keep
// nothing, and for Fish Audio (a short tone). An app that marks through
// Gemini works here only because this list says so: the real one does not.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { answerZdr, zdrRows } from "../ts/fixtures/zdr.mjs";

const port = Number(process.argv[2] ?? process.env.FAKE_AI_PORT ?? 54399);
let calls = 0, voices = 0, followups = 0, last = {};   // `last`: what the newest request said, for GET /last
let tone = null;
const mp3 = () => (tone ??= execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=1", "-b:a", "64k", "-f", "mp3", "-"]));
const delay = Number(process.env.FAKE_AI_DELAY_MS ?? 0);   // how long a call takes (to test what happens meanwhile)

const crit = (names, b) => names.map((name) => ({ name, band: b, comment: `Consistent ${name.toLowerCase()} for band ${b}.` }));
const W = ["Task Response", "Coherence and Cohesion", "Lexical Resource", "Grammatical Range and Accuracy"];
const S = ["Fluency and Coherence", "Lexical Resource", "Grammatical Range and Accuracy", "Pronunciation"];

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/calls") { res.end(JSON.stringify({ calls, voices, followups })); return; }
  if (req.method === "GET" && req.url === "/last") { res.end(JSON.stringify(last)); return; }
  if (answerZdr(req, res, zdrRows())) return;
  if (req.method === "POST" && req.url === "/v1/tts") { req.resume(); voices++; res.setHeader("content-type", "audio/mpeg"); res.end(mp3()); return; }
  if (req.method === "GET" && req.url === "/api/v1/key") { res.end(JSON.stringify({ data: { usage_monthly: calls * 0.0012, limit: 5 } })); return; }
  if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) { res.statusCode = 404; res.end("{}"); return; }
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", async () => {
    calls++;
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const r = JSON.parse(body);
    const user = r.messages.at(-1).content;
    const text = user.filter((p) => p.type === "text").map((p) => p.text).join("\n");
    last = { system: r.messages.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n"), user: text, model: r.model };
    const asked = text.match(/^CEFR level ([ABC][12])\./m)?.[1];   // drafting General English or IELTS practice (level-guide.ts)
    const spoken = user.some((p) => p.type === "input_audio");
    const answer = (text.match(/<student_answer_[0-9a-f]+>([\s\S]*?)<\/student_answer_[0-9a-f]+>/) ?? [])[1]?.trim() ?? "";
    const words = answer.split(/\s+/).filter(Boolean).length;
    let out;
    // the criteria the request's rubric asks for (Task Achievement for Task 1, Task Response otherwise)
    const wanted = r.response_format?.json_schema?.schema?.properties?.criteria?.items?.properties?.name?.enum;
    const schema = r.response_format?.json_schema?.schema?.properties ?? {};
    if (schema.question) {
      followups++;
      out = { question: "What did you enjoy most about the place you described?" };
    } else if (schema.questions && asked) {
      out = { title: `Fake draft ${asked}`, passage: `A made-up text for level ${asked}.`, groups: [], questions: [
        { type: "mc", prompt: `What level is the text for?`, options: [asked, "None", "Any", "All"], answer: 0, key: "A", explanation: "" },
        { type: "sentence", prompt: "Correct: She don't know.", accepted: ["She doesn't know."], key: "She doesn't know.", explanation: "" },
        { type: "open", prompt: "Write about your day.", key: "", explanation: "" }, { type: "speak", prompt: "Say what you like.", key: "", explanation: "" }] };
    } else if (schema.questions) {
      // drafting an assignment from an uploaded worksheet: one line per question,
      // "MC: prompt | option | option" (first option right) or "OPEN: prompt"
      out = { passage: "", groups: [], questions: text.split("\n").map((l) => l.trim()).filter((l) => /^(MC|OPEN):/.test(l)).map((l) => {
        const [kind, rest] = [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()];
        if (kind === "MC") { const [prompt, ...options] = rest.split("|").map((x) => x.trim()); return { type: "mc", prompt, options, answer: 0, explanation: "" }; }
        return { type: "open", prompt: rest, explanation: "" };
      }) };
    } else if (schema.pronunciation) {
      // the one that hears the recording (speech/level.ts, speech/providers.ts)
      const own = schema.pronunciation.properties;
      out = { speech: true, transcript: "I like my town because it is small and quiet and I walk there every day with my friends.", pronunciation: own.mark ? { mark: 4, comment: "Easy to understand." } : { band: 6, comment: "Easy to understand." }, delivery: schema.delivery?.type === "array" ? ["A steady speed"] : {} };
    } else if (schema.criteria?.items?.properties?.mark) {
      // marks for the level (level-marker.ts)
      const first = answer.split(/\s+/).slice(0, 3).join(" ");
      out = { criteria: wanted.map((name) => ({ name, mark: 4, comment: `Good ${name.toLowerCase()} for the level.` })), corrections: first && !spoken ? [{ original: first, better: first, why: "example" }] : [],
        feedback: `Fake level feedback no. ${calls}-${Date.now() % 1e6}.`, flags: [], ...(spoken ? { transcript: "I like my town because it is small and quiet and I walk there every day." } : {}) };
    } else if (spoken) {
      const transcript = "In my town there is a big park near the river and I like to walk there with my friends in the evening because it is quiet and green.";
      out = { transcript, band: 6, criteria: crit(wanted ?? S, 6), corrections: [{ original: "I like to walk there", better: "I enjoy walking there", why: "more natural" }],
        feedback: "Clear answer with good examples. Add more detail about why the place matters to you.", flags: [] };
    } else {
      const b = words >= 50 ? 6.5 : 5;
      const first = answer.split(/\s+/).slice(0, 3).join(" ");
      out = { band: b, criteria: crit(wanted ?? W, b), corrections: first ? [{ original: first, better: first, why: "example correction" }] : [],
        feedback: `A clear position with relevant ideas (${words} words). Develop each main point with a specific example.`,
        words, flags: /plov/i.test(answer) ? ["off_topic"] : [] };
    }
    // a request with the task's picture: it "reads" every picture, except when the task says the picture is blurred
    if (schema.visual) out.visual = /blurred/i.test(text) ? { readable: false, shows: "", facts: [], wrong: [] }
      : { readable: true, shows: "A made-up chart.", facts: ["Bus: 45% in 2005", "Bicycle: 30% in 2025", "Car: 15% in 2025"], wrong: [] };
    last.pictures = user.filter((p) => p.type === "image_url").length;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({
      model: "fake/assessor", choices: [{ message: { content: JSON.stringify(out) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1200, completion_tokens: 600, cost: 0.0012, completion_tokens_details: { reasoning_tokens: 100 } },
    }));
  });
}).listen(port, "0.0.0.0", () => console.log(`fake AI on :${port}`));
