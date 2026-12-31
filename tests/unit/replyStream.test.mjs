// How a reply ends, what of it is shown, and what the model was sent to write it.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const { useFableStore: store } = await import("../../lib/store/index.ts");
const { generateAssistantReply, assemblePrompt, refreshRequest, searchText, flushPendingExtraction } = await import("../../lib/chat/generation.ts");
after(() => flushPendingExtraction()); // or its two-minute timer keeps the run open
const { parseOpenAIStream } = await import("../../lib/providers/openaiStream.ts");
const { CutShort, withoutThinking } = await import("../../lib/providers/streamError.ts");
const { estimateTokens, wornOut } = await import("../../lib/chat/promptBuilder.ts");
const { fitHistoryToBudget, contextSizeFor, replyRoom } = await import("../../lib/chat/tokenBudget.ts");
const { OpenRouterProvider } = await import("../../lib/providers/openrouter.ts");

let answer, asked, contexts;
const lines = (...rows) => new Response(rows.map((r) => JSON.stringify(r) + "\n").join(""));
const say = (content) => ({ message: { content } });
const done = { done: true, done_reason: "stop" };
beforeEach(() => {
  asked = []; contexts = [];
  globalThis.fetch = async (u, i = {}) => {
    u = String(u);
    if (u.includes("/api/chat/core-memory")) { contexts.push(new URL(u, "http://x").searchParams.get("context")); return Response.json({ coreMemory: null }); }
    if (u.includes("11434")) { asked.push(JSON.parse(i.body)); return answer(); }
    return Response.json({ ok: true });
  };
});
const person = (id, name, description = "") => ({ id, name, description, personality: "", scenario: "", firstMessage: "", tags: [] });
const line = (id, content, x = {}) => ({ id, chatId: "c", role: "user", content, timestamp: "2026-01-01T10:00:00Z", ...x });
const open = (chat = {}, more = {}) => store.setState({
  characters: [person("june", "June")], personas: [], isGenerating: false,
  chats: [{ id: "c", name: "c", characterId: "june", providerId: "ollama", modelId: "llama3.1", updatedAt: "2026-01-01", messages: [line("u", "hi")], ...chat }], ...more,
});
const reply = async (...rows) => { answer = () => lines(...rows); open(); const ok = await generateAssistantReply("c"); return { ok, m: store.getState().chats[0].messages[1] }; };

test("an error after some words keeps the words and says why they stop", async () => {
  const { ok, m } = await reply(say("She turned"), { error: "out of memory" });
  assert.equal(ok, true);
  assert.equal(m.content, "She turned");
  assert.match(m.cutOff, /out of memory/);
  store.getState().updateMessageContent("c", m.id, "She turned away.");
  assert.equal(store.getState().chats[0].messages[1].cutOff, undefined);
});

test("an error before any word is a failure notice, not a reply", async () => {
  const { ok, m } = await reply({ error: "model not found" });
  assert.equal(ok, false);
  assert.equal(m.error, true);
  assert.match(m.content, /model not found/);
});

test("a reply that ran out of room, or lost its connection, says so; a finished one does not", async () => {
  assert.match((await reply(say("Once"), { done: true, done_reason: "length" })).m.cutOff, /Max tokens/);
  assert.match((await reply(say("Once"))).m.cutOff, /connection/);
  assert.equal((await reply(say("Once."), done)).m.cutOff, undefined);
});

test("thinking is never shown; nothing but thinking is said plainly", async () => {
  assert.equal((await reply(say("<thi"), say("nk>plan"), say("</think>\n\nHello."), done)).m.content, "Hello.");
  for (const rows of [[say("<think>plan"), done], [{ message: { content: "", thinking: "plan" } }, done]]) {
    const { m } = await reply(...rows);
    assert.equal(m.error, true);
    assert.match(m.content, /only sent its thinking/);
  }
  assert.equal(withoutThinking("plan</think>Hi"), "Hi");
  assert.equal(withoutThinking("I <think> so"), "I <think> so");
});

test("the OpenAI format: errors, a cut, and a last line without a newline", async () => {
  const run = async (...rows) => { let s = ""; try { for await (const t of parseOpenAIStream(new Response(rows.join("\n")).body, "LM Studio")) s += t; } catch (e) { return [s, e]; } return [s, null]; };
  const d = (x) => `data: ${JSON.stringify(x)}`, c = (content, finish_reason = null) => d({ choices: [{ delta: { content }, finish_reason }] });
  assert.deepEqual(await run(c("a"), c("b", "stop")), ["ab", null]);
  assert.deepEqual(await run(c("a"), "data: [DONE]"), ["a", null]);
  const [text, err] = await run(c("a"), "event: error", d({ error: { message: "context overflow" } }));
  assert.equal(text, "a"); assert.match(err.message, /LM Studio error: context overflow/);
  assert.ok((await run(c("a", "length")))[1] instanceof CutShort);
  assert.match((await run(d({ choices: [{ delta: { reasoning_content: "hm" } }] }), "data: [DONE]"))[1].message, /only sent its thinking/);
});

test("the size assumed is the size Ollama is told, and Max tokens is kept free", async () => {
  await reply(say("ok"), done);
  assert.equal(asked[0].options.num_ctx, 8192);
  const h = Array.from({ length: 20 }, () => ({ content: "x".repeat(400) }));
  assert.ok(fitHistoryToBudget("", h, 4096, 3000).messages.length <= 20);
  assert.ok(fitHistoryToBudget("", h, 1200, 100).messages.length > fitHistoryToBudget("", h, 1200, 600).messages.length);
  assert.ok(fitHistoryToBudget("", h, 1200, 9999).messages.length > 1, "a huge Max tokens still leaves half for the chat");
  assert.equal(fitHistoryToBudget("x".repeat(9999), [{ content: "you" }, { content: "prefill" }], 1000, 500, 2).messages.length, 2);
  assert.equal(contextSizeFor("openrouter", "x/new", undefined, 200000), 200000);
  assert.equal(contextSizeFor("openrouter", "x/new", 4000, 200000), 4000);
  // LM Studio's window is fixed when the model loads: a preset may ask for less, never more
  assert.equal(contextSizeFor("lmstudio", "m", undefined, 4096), 4096);
  assert.equal(contextSizeFor("lmstudio", "m", 32768, 4096), 4096);
  assert.equal(contextSizeFor("lmstudio", "m", 2048, 4096), 2048);
  assert.equal(contextSizeFor("lmstudio", "m"), 8192);
});

test("what changes each turn comes after the history, so the start of the prompt stays put", async () => {
  open({ messages: [line("a", "Evening."), line("b", "*nods*", { role: "assistant", characterId: "june" }), line("c", "Any news?")] });
  const first = (await assemblePrompt("c", "june")).history;
  const real = globalThis.fetch;
  globalThis.fetch = async (u, i) => String(u).includes("/api/chat/core-memory") ? Response.json({ coreMemory: null, knownFacts: ["Nora has a sister"], episodes: [], insights: [], sharedLanguage: [], feelings: [] }) : real(u, i);
  const { history, systemPrompt } = await assemblePrompt("c", "june");
  assert.deepEqual(history.slice(0, -1), first.slice(0, -1), "a new memory changes nothing before your newest line");
  assert.match(history.at(-1).content, /^\[Notes for June alone[\s\S]*Nora has a sister[\s\S]*\[End of notes[^\n]*\n\nAny news\?$/);
  assert.match(systemPrompt, /You are June[\s\S]*Nora has a sister/);
});

test("lines a character keeps repeating are named, so the next reply leaves them", async () => {
  const mine = (id, content) => line(id, content, { role: "assistant", characterId: "june" });
  open({ messages: [mine("a", '*She pulls the line taut.* "Forty crowns buys passage. Not lessons."'), line("b", "Forty crowns buys passage."), mine("c", '"Sit down." *She pulls the line taut.*'),
    line("d", "ok"), mine("e", '"Forty crowns buys passage." She waits.'), line("f", "And now?")] });
  const { history } = await assemblePrompt("c", "june");
  const notes = history.at(-1).content.split("[End of notes")[0];
  assert.match(notes, /Do not say or do them again[^\n]*\n  - She pulls the line taut\.\n  - Forty crowns buys passage\.\n/);
  assert.doesNotMatch(notes, /Sit down|She waits|Not lessons/);
  assert.deepEqual(wornOut(["彼女は縄を強く引いた。静かだ。", "彼女は縄を強く引いた。"]), ["彼女は縄を強く引いた。"]);
  open({ messages: [mine("a", "Hello there, stranger."), line("b", "hi")] });
  assert.doesNotMatch(JSON.stringify((await assemblePrompt("c", "june")).history), /already used more than once/);
});

test("in a small window memory leaves room for the conversation", async () => {
  const real = globalThis.fetch, many = (k) => Array.from({ length: 20 }, (_, i) => `${k}${i} ` + "something remembered ".repeat(20));
  globalThis.fetch = async (u, i) => String(u).includes("/api/chat/core-memory")
    ? Response.json({ coreMemory: null, knownFacts: many("FACT"), episodes: many("SCENE").slice(0, 3), insights: many("INSIGHT").slice(0, 2), sharedLanguage: [], feelings: [] }) : real(u, i);
  const messages = Array.from({ length: 30 }, (_, i) => line(`m${i}`, `line ${i} ` + "and so on ".repeat(20), i % 2 ? { role: "assistant", characterId: "june" } : {}));
  messages.push(line("last", "And now?"));
  open({ messages, settings: { contextSize: 4096 } });
  const small = await assemblePrompt("c", "june");
  assert.ok(small.fit.messages.length >= 15, `kept ${small.fit.messages.length}`);
  assert.match(small.systemPrompt, /FACT0 /);
  assert.doesNotMatch(small.systemPrompt, /SCENE0 |FACT15 /);
  open({ messages, settings: { contextSize: 16384 } });
  assert.match((await assemblePrompt("c", "june")).systemPrompt, /FACT15 [\s\S]*SCENE0 [\s\S]*INSIGHT0 /);
  assert.equal(replyRoom(2048, 8192), 2048);
  assert.equal(replyRoom(2048, 4096), 1024);
  assert.equal(replyRoom(2048, 4096, true), 2048);
});

test("a full window lets old lines go in steps, not one a turn", () => {
  const h = Array.from({ length: 80 }, (_, i) => ({ content: `${i} ` + "x".repeat(200) }));
  const starts = Array.from({ length: 30 }, (_, i) => fitHistoryToBudget("", h.slice(0, 50 + i), 2048, 512).messages[0].content);
  assert.ok(new Set(starts).size <= 8, `the start moved ${new Set(starts).size} times in 30 turns`);
  for (let i = 50; i < 80; i++) assert.ok(fitHistoryToBudget("", h.slice(0, i), 2048, 512).usedTokens > 1100, "and most of the room is still used");
});

test("other alphabets are counted as the models count them", () => {
  assert.equal(estimateTokens("a".repeat(400)), 100);
  assert.ok(estimateTokens("彼女は片手で舵綱を取り") >= 9);
  assert.ok(estimateTokens("Она берёт канат одной рукой") >= 12);
});

test("OpenRouter's catalogue is asked once for a model's real size", async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return Response.json({ data: [{ id: "x/new", name: "New", context_length: 131072 }] }); };
  const p = new OpenRouterProvider("k");
  assert.deepEqual([await p.contextLength("x/new"), await p.contextLength("x/other"), n], [131072, undefined, 1]);
});

test("recall is asked with the newest words of a long line", async () => {
  open({ messages: [line("u", "a".repeat(900) + " the lighthouse")] });
  await assemblePrompt("c", "june");
  assert.match(contexts[0], /the lighthouse$/);
});

test("the search keeps the newest line whole, both ends of a long one, and whole characters", () => {
  const long = "x".repeat(2000), ask = "Where is the lantern?";
  for (const [lines, wants] of [
    [["old", long, ask], [ask]],
    [["the ferry " + long, "Can you do that?"], ["the ferry", "Can you do that?"]],
    [[`the lantern ${long} tonight`], ["the lantern", "tonight"]],
    [["a", "", "b"], ["a b"]],
  ]) {
    const s = searchText(lines);
    assert.ok([...s].length <= 600);
    for (const w of wants) assert.ok(s.includes(w), w);
  }
  assert.ok(encodeURIComponent(searchText(["😀".repeat(900) + "!"])));
  assert.equal(searchText([]), "");
});

test("names replace {{char}} and {{user}} in the others' descriptions, the prefill and the memory anchor", async () => {
  const elias = person("elias", "Elias", "{{char}} keeps the light. He trusts {{user}}.");
  open({ memberIds: ["june", "elias"] }, { characters: [person("june", "June"), elias], globalInstructions: { ...store.getState().globalInstructions, prefill: "{{char}} says:" } });
  const p = await assemblePrompt("c", "june");
  assert.match(p.systemPrompt, /Elias: Elias keeps the light/);
  assert.equal(p.prefill, "June says:");
  assert.doesNotMatch(JSON.stringify(p.history), /\{\{/);
  assert.match(refreshRequest(store.getState().chats[0], elias).characterAnchor, /^Elias keeps the light/);
  store.setState({ globalInstructions: { ...store.getState().globalInstructions, prefill: "" } });
});

test("Refresh sends only what that character was there for, and the background model", () => {
  const at = (memberIds) => ({ attendance: { memberIds, personaId: null } });
  open({ memberIds: ["june", "elias"], messages: [line("1", "secret", at(["june"])), line("2", "hello all", at(["june", "elias"])), line("3", "broken", { error: true, ...at(["june", "elias"]) })] },
    { characters: [person("june", "June"), person("elias", "Elias")] });
  const [chat] = store.getState().chats;
  const r = refreshRequest(chat, store.getState().characters[1]);
  assert.deepEqual(r.messages, [{ role: "user", content: "hello all", speaker: "User" }]);
  assert.ok(r.background.ollamaBaseUrl);
});
