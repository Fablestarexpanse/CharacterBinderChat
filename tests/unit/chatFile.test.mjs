// Chats and presets from other apps (lib/import/chatFile.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as F from "../../lib/import/chatFile.ts";
import { toSillyTavern, toFableJson, transcript } from "../../lib/chat/chatExport.ts";

const june = { id: "june", name: "June Okafor" }, elias = { id: "elias", name: "Elias" };
const model = { providerId: "lmstudio", modelId: "m" };
const msg = (i, role, content, extra = {}) => ({ id: `m${i}`, chatId: "c", role, content, timestamp: new Date(Date.UTC(2026, 0, 1, 10, i)).toISOString(), ...(role === "assistant" ? { characterId: "june" } : {}), ...extra });
const chat = { id: "c", name: "Night shift", characterId: "june", createdAt: "2026-01-01T10:00:00.000Z", updatedAt: "2026-01-01T11:00:00.000Z", messages: [
  msg(0, "assistant", `*She leans in.* "Who's this?"`), msg(1, "user", "Nora. I can't sleep."), msg(2, "assistant", "Then stay on the line."),
  msg(3, "user", "A text", { channel: "text" }), msg(4, "assistant", "", { callEvent: { kind: "started" } }), msg(5, "assistant", "broken", { error: true }),
] };
const ctx = { chat, characters: [june, elias], userName: "Nora", personas: [] };

test("our SillyTavern export reads back line for line", () => {
  const lines = transcript(ctx, { pictures: false, clips: false });
  const file = toSillyTavern(ctx, lines);
  assert.equal(F.isSillyTavernChat(file), true);
  const p = F.parseSillyTavernChat(file);
  assert.equal(p.characterName, "June Okafor");
  assert.equal(p.userName, "Nora");
  const said = lines.filter((l) => !l.event && l.text.trim());
  assert.deepEqual(p.lines.map((l) => [l.isUser, l.text]), said.map((l) => [l.isUser, l.text.trim()]));
  const c = F.chatFromSillyTavern(p, "june", model);
  assert.equal(c.imported.from, "sillytavern");
  assert.deepEqual(c.messages.map((m) => [m.role, m.characterId, m.chatId === c.id]), said.map((l) => [l.isUser ? "user" : "assistant", l.isUser ? undefined : "june", true]));
  assert.ok(c.messages.every((m, i, a) => !i || m.timestamp > a[i - 1].timestamp));
});

test("a real SillyTavern file: chosen swipe kept, system lines and bad rows left out", () => {
  const file = [
    { user_name: "Ronan", character_name: "Seraphina", create_date: "2024-05-01@14h32m10s", chat_metadata: { note: "x" } },
    { name: "Seraphina", is_user: false, is_system: false, send_date: "May 1, 2024 2:32pm", mes: "Chosen.", swipe_id: 1, swipes: ["First.", "Chosen."], extra: {} },
    { name: "Ronan", is_user: true, send_date: "2024-05-01@14h33m00s", mes: "Hello." },
    { name: "System", is_system: true, is_user: false, mes: "hidden" },
    { name: "Seraphina", is_user: false, send_date: 1714574040000, mes: "  " },
  ].map((r) => JSON.stringify(r)).join("\r\n") + "\n{not json\n";
  const p = F.parseSillyTavernChat(file);
  assert.deepEqual(p.lines.map((l) => l.text), ["Chosen.", "Hello."]);
  assert.equal(p.skipped, 3);
  assert.equal(new Date(p.lines[1].time).getMinutes(), 33);
});

test("refused: a group file, an empty file, too many lines, not a chat", () => {
  const head = JSON.stringify({ user_name: "R", character_name: "A" });
  const row = (name) => JSON.stringify({ name, is_user: false, mes: "hi" });
  assert.match(F.parseSillyTavernChat([head, row("A"), row("B")].join("\n")).error, /group chat/);
  assert.match(F.parseSillyTavernChat(head).error, /no messages/);
  assert.match(F.parseSillyTavernChat([head, ...Array(F.CHAT_CAPS.lines + 1).fill(row("A"))].join("\n")).error, /more than/);
  assert.equal(F.isSillyTavernChat(JSON.stringify({ spec: "chara_card_v2", data: {} })), false);
  assert.equal(F.isSillyTavernChat("hello"), false);
});

test("dates in every form SillyTavern writes", () => {
  assert.equal(new Date(F.readDate("2024-05-01@14h32m10s")).getSeconds(), 10);
  assert.equal(F.readDate(1714574040), 1714574040000);
  assert.equal(F.readDate("2024-05-01T14:32:10.000Z"), Date.UTC(2024, 4, 1, 14, 32, 10));
  assert.equal(F.readDate("nonsense"), null);
});

test("a name matches one character, never a guess between two", () => {
  assert.equal(F.byName("  june okafor ", [june, elias]).id, "june");
  assert.equal(F.byName("June Okafor", [june, { id: "j2", name: "June Okafor" }]), undefined);
  assert.equal(F.byName("Nobody", [june]), undefined);
});

test("our own export comes back as a new chat with its lines and channels, without calls or broken lines", () => {
  const json = JSON.parse(toFableJson(ctx, new Map()));
  assert.equal(F.isFableChat(json), true);
  const r = F.chatFromFable(json, [{ id: "other-id", name: "June Okafor" }], model);
  assert.notEqual(r.chat.id, "c");
  assert.equal(r.chat.characterId, "other-id");
  assert.equal(r.skipped, 2);
  assert.deepEqual(r.chat.messages.map((m) => [m.role, m.content, m.channel, m.characterId]), [
    ["assistant", chat.messages[0].content, undefined, "other-id"], ["user", "Nora. I can't sleep.", undefined, undefined],
    ["assistant", "Then stay on the line.", undefined, "other-id"], ["user", "A text", "text", undefined]]);
  assert.match(F.chatFromFable(json, [elias], model).error, /June Okafor is not in your Library/);
});

test("a group export keeps who was there, under the ids they have here", () => {
  const g = { ...chat, memberIds: ["june", "elias"], messages: [msg(0, "user", "Both of you.", { attendance: { memberIds: ["june", "elias"], personaId: "p" } }),
    { ...msg(1, "assistant", "Here."), characterId: "elias", attendance: { memberIds: ["june", "elias"], personaId: "p" } }] };
  const json = JSON.parse(toFableJson({ ...ctx, chat: g }, new Map()));
  const r = F.chatFromFable(json, [{ id: "J", name: "June Okafor" }, { id: "E", name: "Elias" }], model);
  assert.deepEqual(r.chat.memberIds, ["J", "E"]);
  assert.equal(r.chat.messages[1].characterId, "E");
  assert.deepEqual(r.chat.messages[1].attendance, { memberIds: ["J", "E"], personaId: null });
});

test("a preset: the settings we also have, and the rest named", () => {
  const st = { temperature: 0.9, top_p: 0.95, top_k: 0, frequency_penalty: 0.2, presence_penalty: 0, repetition_penalty: 1, openai_max_tokens: 600, openai_max_context: 16000,
    assistant_prefill: "Sure:", min_p: 0.05, names_behavior: 0, prompts: [{ identifier: "main", content: "Write vividly." }, { identifier: "jailbreak", content: "x" }, { identifier: "nsfw", content: "" }] };
  assert.equal(F.isSillyTavernPreset(st), true);
  const { preset, leftOut } = F.presetFromSillyTavern(st, "My Preset.json");
  assert.deepEqual(preset, { name: "My Preset", params: { temperature: 0.9, topP: 0.95, frequencyPenalty: 0.2, presencePenalty: 0, maxTokens: 600, contextSize: 16000 }, customPrompt: "Write vividly.", prefill: "Sure:" });
  assert.deepEqual(leftOut, ["1 more prompt in its list", "min_p", "names_behavior"]);
  const text = F.presetFromSillyTavern({ temp: 9, rep_pen: 1.1, genamt: 350, max_length: 8192, typical_p: 1 }, "t.json");
  assert.deepEqual(text.preset.params, { temperature: 5, repetitionPenalty: 1.1, maxTokens: 350, contextSize: 8192 });
  assert.equal(F.isSillyTavernPreset({ spec: "chara_card_v2", temperature: 1, top_p: 1 }), false);
  assert.equal(F.isSillyTavernPreset({ temperature: 1 }), false);
  assert.equal(F.isSillyTavernPreset({ entries: {}, temperature: 1, top_p: 1 }), false);
});
