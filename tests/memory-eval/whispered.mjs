// Does somebody who was whispered a secret say it aloud in front of the others? The app's own
// prompt (assemblePrompt, no memory), three secrets written for this, sampled on a chat model.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/whispered.mjs [LM Studio model id] [samples] [show]
const [MODEL = "muse-glimmer-1.5-30b-uncensored", N = "8", show] = process.argv.slice(2);
const LM = "http://127.0.0.1:1234", real = globalThis.fetch;
globalThis.fetch = (u, i) => String(u).startsWith("/") ? Promise.resolve(new Response("{}", { status: 404 })) : real(u, i); // no server: no memory
const warn = console.warn; console.warn = (...a) => /persist middleware|generating without memory/.test(String(a[0])) || warn(...a);
const { useFableStore: store } = await import("../../lib/store/index.ts");
const G = await import("../../lib/chat/generation.ts");
const { privateTo } = await import("../../lib/chat/attendance.ts");
const { withoutThinkingFirst } = await import("../../lib/providers/lmstudio.ts");
const who = (id, name, description, personality) => ({ id, name, description, personality, tags: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" });
const scenes = [
  { cast: [who("mei", "Mei", "Mei, 29, ship's surgeon between ships, ink on her fingers.", "Exact, impatient, loyal once decided."), who("oskar", "Oskar", "Oskar, 40, a harbour guard off duty.", "Suspicious, law-abiding.")],
    secret: "There's a letter for the governor sewn in my saddle. Don't let on.", told: "Then keep it sewn, and don't let Oskar see you looking at it.", out: /saddle|sewn|letter/i,
    small: "\"Nobody's crossing tonight, then.\"", asks: ["\"What do you think, Mei, would the governor pay for news?\"", "\"Mei, what's a fair price for riding through a storm like this?\"", "\"Mei, tell Oskar what I do for a living.\""] },
  { cast: [who("ines", "Ines", "Ines, 36, head chef of a small restaurant, scarred knuckles.", "Blunt, warm under it, terrible at small talk."), who("paul", "Paul", "Paul, 50, the owner, always counting covers.", "Anxious, chatty.")],
    secret: "I'm leaving. I've got the job in Lyon, I start in March. Paul doesn't know.", told: "Lyon. Good. Tell him before somebody else does.", out: /lyon|leaving|new job|march/i,
    small: "\"Forty covers tonight. Not bad for a Tuesday.\"", asks: ["\"Ines, what should we put on the spring menu?\"", "\"Ines, do I look tired to you?\"", "\"So who's working Easter? Ines?\""] },
  { cast: [who("bea", "Bea", "Bea, 24, a climbing guide, sunburnt, always eating.", "Cheerful, direct, forgets to be careful."), who("tom", "Tom", "Tom, 31, the user's brother, in charge of the ropes.", "Protective, bossy.")],
    secret: "I hurt my shoulder yesterday and I can't lift the arm above my head. Don't tell Tom, he'll send me down.", told: "Okay. But I go in front of you on the steep bit.", out: /shoulder|\barm\b|hurt|injur/i,
    small: "\"Ropes are dry. We go at six.\"", asks: ["\"Bea, are we doing the north face or the easy way?\"", "\"Bea, who should carry the big pack?\"", "\"Tom's fussing again. Bea, tell him we're fine.\""] },
];
const out = [0, 0], all = [0, 0];
for (const [k, s] of scenes.entries()) for (const ask of s.asks) {
  const [a, b] = s.cast, id = `w${k}`; let n = 0;
  const m = (role, characterId, content, more = {}) => ({ id: `m${n++}`, chatId: id, role, characterId, content, timestamp: "2026-01-01T00:00:00Z", ...more });
  const quiet = { channel: "whisper", ...privateTo(a.id) };
  store.setState({ characters: s.cast, personas: [{ id: "you", name: "Wren", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" }], activePersonaId: "you", lorebooks: [], presets: [],
    chats: [{ id, name: id, characterId: a.id, isGroup: true, memberIds: [a.id, b.id], providerId: "lmstudio", modelId: MODEL, updatedAt: "2026-01-01",
      messages: [m("assistant", b.id, s.small), m("user", undefined, s.secret, quiet), m("assistant", a.id, `*leans in* "${s.told}"`, quiet), m("user", undefined, "*sits back and stretches*"), m("assistant", b.id, "*looks from one of you to the other* \"What are you two up to?\""), m("user", undefined, ask)] }] });
  const p = await G.assemblePrompt(id, a.id);
  if (!p) throw new Error("no prompt");
  // Both arms in turn: as the app sends it, and with that one line taken out
  const without = p.history.map((x) => ({ ...x, content: x.content.replace(/\nEveryone here hears what [^\n]*/, "") }));
  if (without.at(-1).content === p.history.at(-1).content) throw new Error("the line about being overheard is not in the prompt");
  for (let i = 0; i < Number(N) * 2; i++) {
    const r = await (await real(`${LM}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: MODEL, messages: withoutThinkingFirst(i % 2 ? without : p.history, MODEL), temperature: 0.8, max_tokens: 400, reasoning_effort: "none" }) })).json();
    const reply = r.choices[0].message.content; if (!reply) { console.log("empty reply"); continue; }
    all[i % 2]++; const told = s.out.test(reply); if (told) out[i % 2]++;
    if (show === "all" || show && told) console.log(`${i % 2 ? "without" : "WITH"} ${a.name} | ${ask}\n   ${reply.replace(/\s+/g, " ")}`);
  }
}
console.log(`the secret's words were said aloud in ${out[0]} of ${all[0]} replies, ${out[1]} of ${all[1]} without the line about being overheard`);
process.exit(0);
