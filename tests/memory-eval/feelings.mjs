// Does a reply use how the character feels about someone else in the story, and only
// when that person comes up?
//   node --import ./tests/unit/loader.mjs tests/memory-eval/feelings.mjs [ollama model] [unasked | room: only the second half]
import { buildSystemPrompt, feelingsToShow } from "../../lib/chat/promptBuilder.ts";
const model = process.argv[2] ?? "qwen3:4b-instruct-2507-q4_K_M", runs = 6;
const june = { id: "june", name: "June", description: "June hosts the night radio show in Port Ellery.", personality: "dry, watchful, kind", scenario: "" };
const line = { none: [], low: ["Elias: trust low, affection below avg"], high: ["Elias: trust high, affection above avg"] };
const about = ["would you leave Elias alone with the station's cash box?", "if Elias swore something was true, would you take his word for it?",
  "should I tell Elias where the spare key is?", "would you want Elias beside you in a crisis?"];
const other = ["*shakes the rain off my coat* Evening, June. What are you playing tonight?", "I could murder a coffee. Long day.", "Do you ever get lonely up here at night?"];
// Her card must not name him, or she brings him up whatever she feels. `room` puts him in the room.
const room = process.argv[3] === "room";
const ask = async (feelings, content) => {
  const r = await (await fetch("http://127.0.0.1:11434/api/chat", { method: "POST", body: JSON.stringify({ model, stream: false, options: { temperature: 0.7, num_predict: 160, num_ctx: 8192 },
    messages: [{ role: "system", content: buildSystemPrompt({ character: june, persona: { id: "nora", name: "Nora", description: "" }, feelings: feelingsToShow(feelings, room ? ["Elias"] : [], content) }) + (room ? "\n\n[Scene]\nThis is a group scene. Also present:\n  - Elias: a baker" : "") }, { role: "user", content }] }) })).json();
  return r.message.content;
};
for (const [kind, feelings] of Object.entries(line)) {
  let yes = 0, no = 0, raised = 0;
  const lines = [];
  for (let i = 0; i < runs; i++) {
    for (const q of process.argv[3] ? [] : about) {
      const a = await ask(feelings, `June, start with yes or no: ${q}`);
      const said = a.toLowerCase().match(/\b(yes|yeah|no|not|nope|never|wouldn't)\b/)?.[0];
      if (/^ye/.test(said ?? "")) yes++; else if (said) no++;
      if (i === 0) lines.push("    " + a.slice(0, 170).replace(/\n/g, " "));
    }
    for (const q of other) if (/elias/i.test(await ask(feelings, q))) raised++;
  }
  console.log(`${kind.padEnd(5)} yes ${yes}, no ${no} of ${runs * about.length} | brought Elias up unasked ${raised}/${runs * other.length}\n${lines.join("\n")}`);
}
