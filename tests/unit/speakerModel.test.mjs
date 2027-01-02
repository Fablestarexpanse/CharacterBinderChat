// A model for each character (lib/chat/speakerModel.ts, setMemberModel)
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const M = await import("../../lib/chat/speakerModel.ts");
const { useFableStore } = await import("../../lib/store/index.ts");

const chat = { providerId: "lmstudio", modelId: "big", memberIds: ["a", "b", "c"], memberModels: { b: { providerId: "openrouter", modelId: "cloud/one" }, c: { providerId: "ollama", modelId: "small" } } };

test("a member with a model of their own answers with it, everyone else with the chat's", () => {
  assert.deepEqual(M.modelFor(chat, "a"), { providerId: "lmstudio", modelId: "big" });
  assert.deepEqual(M.modelFor(chat, "b"), { providerId: "openrouter", modelId: "cloud/one" });
  assert.deepEqual(M.modelFor(chat, undefined), { providerId: "lmstudio", modelId: "big" });
  assert.deepEqual(M.modelFor({}, "a"), { providerId: "ollama", modelId: "llama3.2:latest" });
  assert.deepEqual(M.modelFor({ ...chat, memberModels: { a: { providerId: "ollama", modelId: "" } } }, "a").modelId, "big", "an empty choice is no choice");
});

test("two models on this computer are counted, a cloud one is not, a member who left is not", () => {
  assert.deepEqual(M.localModelsOf(chat), ["big", "small"]);
  assert.deepEqual(M.localModelsOf({ ...chat, memberIds: ["a", "b"] }), ["big"]);
  assert.deepEqual(M.localModelsOf({ providerId: "openrouter", modelId: "x", characterId: "a" }), []);
});

test("taking the last choice away leaves no field behind", () => {
  const one = M.withMemberModel(undefined, "a", { providerId: "ollama", modelId: "m", extra: 1 });
  assert.deepEqual(one, { a: { providerId: "ollama", modelId: "m" } });
  assert.equal(M.withMemberModel(one, "a", null), undefined);
  assert.deepEqual(Object.keys(M.withMemberModel(chat.memberModels, "b", null)), ["c"]);
});

beforeEach(() => useFableStore.setState({ chats: [{ id: "g", name: "G", memberIds: ["a", "b"], characterId: "a", modelId: "big", providerId: "lmstudio", messages: [], createdAt: "", updatedAt: "" }] }));

test("the store sets and clears a member's model without touching the chat's", () => {
  const s = useFableStore.getState();
  s.setMemberModel("g", "b", { providerId: "ollama", modelId: "small" });
  let g = useFableStore.getState().chats[0];
  assert.deepEqual(M.modelFor(g, "b"), { providerId: "ollama", modelId: "small" });
  assert.equal(g.modelId, "big");
  s.setMemberModel("g", "b", null);
  g = useFableStore.getState().chats[0];
  assert.ok(!("memberModels" in g));
});
