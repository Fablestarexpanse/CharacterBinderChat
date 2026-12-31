// Does a character remember who told them something, once the talk itself is out of the
// prompt? The real prompt, a real model in LM Studio (http://127.0.0.1:1234), a database
// in memory. Three possible tellers, so guessing gets about a third.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/who-told.mjs <model id> [show]
process.env.FABLE_DB_PATH = ":memory:";
globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
console.warn = console.info = () => {};
const [model, show] = process.argv.slice(2);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { assemblePrompt } = await import("../../lib/chat/generation.ts");
const { getStore } = await import("../../lib/db/index.ts");
const { withoutThinkingFirst } = await import("../../lib/providers/lmstudio.ts");
const { GET } = await import("../../app/api/chat/core-memory/route.ts");
const real = globalThis.fetch;
globalThis.fetch = async (u) => String(u).startsWith("/api/chat/core-memory") ? GET(new Request("http://localhost" + u)) : new Response("{}", { status: 503 });
const person = (id, name, description) => ({ id, name, description, personality: "", scenario: "", firstMessage: "", exampleDialogues: "", systemPrompt: "", tags: [] });
const everyone = ["june", "marcus", "elias"];
const news = [
  ["bakery", "The Bakery", "closing_in", "April", "that the bakery is closing in April"],
  ["ferry", "The Ferry", "cancelled_until", "Friday", "that the ferry is cancelled until Friday"],
  ["philippa", "Philippa", "is_getting", "divorced", "that Philippa is getting divorced"],
  ["lighthouse", "The Lighthouse", "sold_to", "a hotel company", "that the lighthouse was sold"],
];
const jobs = [];
for (const [n, [id, name, predicate, object, topic]] of news.entries()) for (const teller of ["player", "june", "marcus"]) {
  const chatId = `${n}-${teller}`;
  store.setState({ activePersonaId: "nora", personas: [{ id: "nora", name: "Nora", description: "A photographer." }], lorebooks: [],
    characters: [person("june", "June", "June, a night radio host."), person("marcus", "Marcus", "Marcus, a fisherman."), person("elias", "Elias", "Elias, a baker.")],
    chats: [{ id: chatId, name: chatId, characterId: "june", memberIds: everyone, absentIds: [], providerId: "lmstudio", modelId: model,
      messages: [{ id: chatId + "q", chatId, role: "user", timestamp: "", attendance: { memberIds: everyone, personaId: "nora" },
        content: `Elias, start your answer with a name, or "I don't remember". Who told you ${topic}?` }] }] });
  const s = getStore();
  s.patchAppState({ upserts: { chats: store.getState().chats, characters: store.getState().characters } });
  s.ensureEntity(chatId, "player", "character", "Nora");
  s.ensureEntity(chatId, id, "concept", name);
  s.assertFact(chatId, { subjectId: id, predicate, objectLiteral: object, knownTo: [...everyone, "player"], source: teller });
  const p = await assemblePrompt(chatId, "elias");
  if (show) console.log(p.systemPrompt.split("\n").filter((l) => l.includes(object)).join("\n"));
  jobs.push({ want: { player: "nora", june: "june", marcus: "marcus" }[teller], history: p.history });
}
let right = 0, wrongName = 0, unsure = 0; const queue = show ? [] : [...jobs, ...jobs, ...jobs], t = Date.now(), said = [];
await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) {
  const j = queue.shift();
  const r = await (await real(`${process.env.FABLE_EVAL_LLM ?? "http://127.0.0.1:1234"}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages: withoutThinkingFirst(j.history, model), temperature: 0.7, max_tokens: 900, reasoning_effort: "none" }) })).json();
  const a = (r.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const first = (a.toLowerCase().match(/don.?t remember|nora|you did|you told|june|marcus/) ?? ["?"])[0].replace(/^you.*/, "nora");
  if (first === j.want) right++; else if (/don|\?/.test(first)) unsure++; else wrongName++;
  said.push(`${j.want}: ${a.slice(0, 90).replace(/\n/g, " ")}`);
} }));
if (!show) console.log(`${right}/${right + wrongName + unsure} right, ${wrongName} named the wrong person, ${unsure} did not remember, ${Math.round((Date.now() - t) / 1000)} s\n` + said.slice(0, 6).join("\n"));
process.exit(0);
