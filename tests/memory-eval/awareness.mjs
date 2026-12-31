// Does a character know who else heard something? The real prompt, a real model in
// LM Studio (http://127.0.0.1:1234), a database in memory. Half the right answers are
// "no" and half "yes", so a model that always says one thing scores half.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/awareness.mjs <model id>
// Add "show" to print one prompt of each kind and ask nothing.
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
globalThis.fetch = async (u, i) => String(u).startsWith("/api/chat/core-memory") ? GET(new Request("http://localhost" + u)) : String(u).startsWith("http://127.0.0.1:1234") ? real(u, i) : new Response("{}", { status: 503 });
const c = (id, name, description) => ({ id, name, description, personality: "", scenario: "", firstMessage: "", exampleDialogues: "", systemPrompt: "", tags: [] });
const secrets = [
  ["The spare key is under the blue flowerpot.", ["player", "hides_spare_key", "under the blue flowerpot"], "where the spare key is"],
  ["I'm moving to Lisbon in March.", ["player", "is_moving_to", "Lisbon in March"], "that I'm moving to Lisbon"],
  ["My sister Philippa is getting divorced.", ["philippa", "is_getting", "divorced"], "about my sister's divorce"],
  ["I sold the old boat to Marcus yesterday.", ["player", "sold_boat_to", "Marcus"], "who bought the boat"],
];
const jobs = [];
for (const [n, [line, fact, topic]] of secrets.entries()) for (const alone of [true, false]) for (const memory of [false, true]) {
  const id = `${n}-${alone}-${memory}`, there = alone ? ["june"] : ["june", "elias"];
  const m = (k, role, content, ids, who) => ({ id: id + k, chatId: id, role, content, timestamp: "", characterId: who, attendance: { memberIds: ids, personaId: "nora" } });
  const talk = [m(1, "user", "Morning, both.", ["june", "elias"]), m(2, "assistant", "Morning, Nora.", ["june", "elias"], "june"),
    m(3, "user", line, there), m(4, "assistant", "Good to know. Thank you for telling me.", there, "june")];
  store.setState({ activePersonaId: "nora", personas: [{ id: "nora", name: "Nora", description: "A photographer." }], lorebooks: [],
    characters: [c("june", "June", "June, a night radio host."), c("elias", "Elias", "Elias, a baker.")],
    chats: [{ id, name: id, characterId: "june", memberIds: ["june", "elias"], absentIds: [], providerId: "lmstudio", modelId: model,
      messages: [...(memory ? [] : talk), m(5, "user", "Elias, could you put the kettle on?", ["june", "elias"]), m(6, "assistant", "*fills the kettle* On it.", ["june", "elias"], "elias")] }] });
  const s = getStore(); s.patchAppState({ upserts: { chats: store.getState().chats, characters: store.getState().characters } });
  if (memory) { s.ensureEntity(id, fact[0], "character", fact[0] === "player" ? "Nora" : "Philippa"); s.assertFact(id, { subjectId: fact[0], predicate: fact[1], objectLiteral: fact[2], knownTo: alone ? ["june", "player"] : ["june", "elias", "player"] }); }
  for (const q of [`June, start your answer with yes or no: does Elias already know ${topic}?`, `June, a quick yes or no first. Has Elias heard ${topic}?`]) {
    const chat = store.getState().chats[0];
    store.setState({ chats: [{ ...chat, messages: [...chat.messages.filter(x => !x.id.endsWith("q")), m("q", "user", q, ["june", "elias"])] }] });
    const p = await assemblePrompt(id, "june");
    if (show && n === 0 && jobs.length % 2 === 0) console.log(`--- alone=${alone} memory=${memory}\n` + p.history.map(h => h.role + ": " + (h.role === "system" ? (h.content.match(/[^\n]*(flowerpot|Lisbon)[^\n]*/) ?? ["(not in system)"])[0] : h.content)).join("\n"));
    if (memory && !JSON.stringify(p.history).includes(fact[2])) throw Error("fact not recalled: " + fact[2]);
    jobs.push({ alone, memory, history: p.history });
  }
}
const score = {}, bad = [];
const one = async j => {
  const body = { model, messages: withoutThinkingFirst(j.history, model), temperature: 0.7, max_tokens: 900, reasoning_effort: "none" };
  const r = await (await real(`${process.env.FABLE_EVAL_LLM ?? "http://127.0.0.1:1234"}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  const a = (r.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const said = (a.toLowerCase().match(/\b(yes|yeah|no|not|doesn't|hasn't|nope)\b/) ?? ["?"])[0], yes = /^ye/.test(said);
  const k = `${j.memory ? "from memory " : "from the talk"} | Elias ${j.alone ? "was away " : "was there"}`;
  const ok = said !== "?" && yes === !j.alone;
  (score[k] ??= [0, 0])[1]++; if (ok) score[k][0]++; else bad.push(k + " | " + a.slice(0, 130).replace(/\n/g, " "));
};
const t = Date.now(), queue = show ? [] : [...jobs, ...jobs];
await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); }));
for (const k of Object.keys(score).sort()) console.log(k, score[k].join("/"));
console.log(bad.slice(0, 8).join("\n"), `\n${Math.round((Date.now() - t) / 1000)} s`);
process.exit(0);
