// The narrator's pure parts (lib/chat/narrator.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNarrate, sceneLines, transcript, cleanNarration, narratorDue, narratorLine, narratorText } from "../../lib/chat/narrator.ts";
import { worldNow, startOf } from "../../lib/chat/worldEvents.ts";

test("/narrate asks, with or without saying what happens", () => {
  assert.deepEqual(parseNarrate("/narrate"), { steer: "" });
  assert.deepEqual(parseNarrate("/narrate  the ferry\narrives "), { steer: "the ferry arrives" });
  assert.equal(parseNarrate("I narrate my day"), null);
});

test("the narrator reads only what was said aloud", () => {
  const chat = { messages: [
    { role: "user", content: "aloud" }, { role: "user", content: "secret", channel: "whisper" }, { role: "assistant", content: "texted", channel: "text" },
    { role: "assistant", content: "on the phone", channel: "call" }, { role: "assistant", content: "", callEvent: { kind: "started" } },
    { role: "assistant", content: "oops", error: true }, { role: "assistant", content: "picture", imageJobId: "j" }, { role: "assistant", content: "spoken" },
  ] };
  assert.deepEqual(sceneLines(chat).map((m) => m.content), ["aloud", "spoken"]);
});

test("the script names speakers, leaves narrator and event lines as they are, and keeps the newest", () => {
  const lines = [{ role: "user", content: "old ".repeat(30) }, { role: "assistant", content: "Hello." }, { role: "user", content: "[Narrator: The door opens.]", narrator: true }];
  const name = (m) => (m.role === "user" ? "Nora" : "June");
  assert.equal(transcript(lines.slice(1), name), "June: Hello.\n\n[Narrator: The door opens.]");
  assert.equal(transcript(lines, name, 60), "June: Hello.\n\n[Narrator: The door opens.]");
});

test("model output is made fit to be one line of the chat", () => {
  assert.equal(cleanNarration("Narrator: The ferry [late] docks at last."), "The ferry late docks at last.");
  assert.equal(cleanNarration("[Narrator: Rain begins to fall on the quay.]"), "Rain begins to fall on the quay.");
  assert.equal(cleanNarration("  ok "), null);
  const long = cleanNarration("One sentence here. ".repeat(80));
  assert.ok(long.length <= 900 && long.endsWith("."));
  assert.equal(narratorText(narratorLine("The door opens.")), "The door opens.");
});

test("it speaks by itself only after enough of your lines without it", () => {
  const you = { role: "user", content: "x" }, them = { role: "assistant", content: "y" }, n = { role: "user", content: "[Narrator: z]", narrator: true };
  assert.equal(narratorDue([you, them, you], 0), false);
  assert.equal(narratorDue([you, them, you], 2), true);
  assert.equal(narratorDue([you, them, n, you], 2), false);
  assert.equal(narratorDue([n, you, them, you], 2), true);
});

test("a narrator line does not count toward an event's length", () => {
  const storm = startOf({ text: "a storm", lasts: 2 });
  assert.equal(worldNow([storm, { role: "user", content: "[Narrator: z]", narrator: true }]).active[0].since, 0);
});
