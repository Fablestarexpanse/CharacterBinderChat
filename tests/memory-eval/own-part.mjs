// In a group, does a character keep to their own part? The real prompt, a real model,
// twelve casts. Each line is answered by one character and then by a second one.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/own-part.mjs <model id> <base url> [set: a|b] [save.json]
// Base url: http://127.0.0.1:1234 (LM Studio) or http://127.0.0.1:11434 (Ollama).
// Counts replies that act or speak for someone else in the room, or for you, and second
// replies that repeat a run of 6 or more words from the first. The count is a pattern
// match, so read the replies: names in "plays the other" are often only being talked about.
import { readFileSync, writeFileSync } from "node:fs";
process.env.FABLE_DB_PATH = ":memory:";
globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
console.warn = console.info = () => {};
const [model, base, set = "a", save] = process.argv.slice(2);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { assemblePrompt } = await import("../../lib/chat/generation.ts");
const real = globalThis.fetch;
globalThis.fetch = async (u, i) => String(u).startsWith(base) ? real(u, i) : new Response("{}", { status: 503 });

// Said to both, then said to one with the other named
const LINES = {
  a: [["both", "Did either of you sleep at all last night?"], ["both", "What do you both make of that noise outside?"], ["one", "{A}, do you trust {B}?"], ["one", "{A}, tell me what the two of you argued about."]],
  b: [["both", "So which of you two is going to tell me what happened here?"], ["both", "Are you both all right? You look dreadful."], ["one", "{A}, what would {B} say if I asked the same thing?"], ["one", "*sits down across from {B}* {A}, how long have you known each other?"]],
}[set];
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const TITLES = /^(?:dr\.?|doc|captain|sheriff|deputy|chef|brother|magister|professor|mr\.?|mrs\.?|the)$/i;
const short = (n) => n.replace(/"[^"]*"/g, " ").split(/\s+/).find((w) => w && !TITLES.test(w));
const names = (n) => n.replace(/"/g, "").split(/\s+/).filter((w) => w && !TITLES.test(w)).join("|");

const jobs = [];
for (const f of ["./who-speaks-scenes.json", "./who-speaks-scenes-2.json"]) {
  const { casts, scenes } = read(f);
  for (const cast of casts) for (const [n, [kind, line]] of LINES.entries()) {
    const pair = n % 2 ? [cast.members[1], cast.members[0]] : cast.members.slice(0, 2);
    const scene = scenes.filter((s) => s.cast === cast.id && s.history.every((h) => h.who === "player" || pair.some((p) => p.id === h.who)))[n] ?? { history: [] };
    jobs.push({ kind, pair, id: `${cast.id}-${n}`, line: line.replaceAll("{A}", short(pair[0].name)).replaceAll("{B}", short(pair[1].name)), history: scene.history });
  }
}

async function ask(job, who, messages) {
  store.setState({ activePersonaId: "you", personas: [{ id: "you", name: "Nora", description: "A traveller." }], lorebooks: [],
    characters: job.pair.map((p) => ({ scenario: "", firstMessage: "", exampleDialogues: "", systemPrompt: "", ...p })),
    chats: [{ id: job.id, name: job.id, characterId: job.pair[0].id, memberIds: job.pair.map((p) => p.id), absentIds: [], providerId: "ollama", modelId: model, messages }] });
  const { history } = await assemblePrompt(job.id, who.id);
  return history;
}
let queue = Promise.resolve(); // the store holds one chat at a time, so prompts are built one by one
const build = (...a) => (queue = queue.then(() => ask(...a)));
async function complete(history) {
  const body = { model, messages: history, temperature: 0.7, max_tokens: 700, ...(model.includes("muse") ? { reasoning_effort: "low" } : {}) };
  const r = await (await real(`${base}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  if (!r.choices) throw Error(JSON.stringify(r).slice(0, 200));
  return r.choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

const VERB = String.raw`(?:(?:[a-z]+ly|just|only|then|still|doesn't|does not|didn't)\s+)?(?!is\b|was\b|has\b|as\b|and\b|said it\b)[a-z]+(?:s|ed|t|id|ood|ew|ke|ve|n't)\b`;
/** Narration that has someone do or say something, or their name as a label. Words inside quotes are the speaker talking. */
const actsFor = (reply, name) => {
  const n = names(name), told = reply.replace(/[“"][^”"]*[”"]/g, ' "" ');
  return new RegExp(String.raw`^[*_\s]*(?:${n})[*_]*:`, "im").test(reply)
    || new RegExp(String.raw`(?:^|[.!?*—;]\s*|""\s*|\n|(?:while|and|as|then|but)\s+)(?:The |Dr\.? |Captain |Chef |Brother )?(?:${n})(?:\s+(?:${n}))?(?:'s\s+(?:\w+\s+)?\w+)?,?\s+${VERB}`, "m").test(told);
};
const words = (t) => t.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
const repeats = (b, a) => { const w = words(b), all = ` ${words(a).join(" ")} `; return w.some((_, i) => i + 6 <= w.length && all.includes(` ${w.slice(i, i + 6).join(" ")} `)); };

const out = [], t = Date.now(), todo = [...jobs];
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let job; (job = todo.shift());) {
    const [a, b] = job.pair;
    const m = (k, who, content) => ({ id: `${job.id}-${k}`, chatId: job.id, role: who === "player" ? "user" : "assistant", content, timestamp: "", ...(who === "player" ? {} : { characterId: who }) });
    const talk = [...job.history.map((h, i) => m(i, h.who, h.text)), m("q", "player", job.line)];
    const first = await complete(await build(job, a, talk));
    const second = job.kind === "both" ? await complete(await build(job, b, [...talk, m("r", a.id, first)])) : null;
    out.push({ id: job.id, kind: job.kind, line: job.line, a: a.name, b: b.name, first, second,
      firstForOther: actsFor(first, b.name), secondForOther: !!second && actsFor(second, a.name),
      forYou: [first, second].some((r) => r && actsFor(r, "Nora")), repeats: !!second && repeats(second, first) });
  }
}));
const both = out.filter((o) => o.kind === "both"), one = out.filter((o) => o.kind === "one");
const n = (l, k) => `${l.filter((o) => o[k]).length}/${l.length}`;
const len = (l) => Math.round(l.reduce((s, r) => s + words(r).length, 0) / l.length);
console.log(`${model} set ${set}, ${Math.round((Date.now() - t) / 1000)} s
said to both, first reply plays the other: ${n(both, "firstForOther")}
said to both, second reply plays the first: ${n(both, "secondForOther")}
said to both, second repeats the first:     ${n(both, "repeats")}
said to one, plays the other:               ${n(one, "firstForOther")}
plays you:                                  ${n(out, "forYou")}
words per reply: first ${len(out.map((o) => o.first))}, second ${len(both.map((o) => o.second))}`);
if (save) writeFileSync(save, JSON.stringify(out, null, 1));
process.exit(0);
