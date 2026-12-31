// Trial, nothing in the app: does the memory model give three different people three
// different, fitting views of the same scene? Each view is written by the memory model in
// Ollama; a stronger model in LM Studio is then shown it without a name and asked which of
// the three thinks it (guessing gets a third), and whether the scene bears it out.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/views.mjs <judge model id> [show]
const { withoutThinkingFirst } = await import("../../lib/providers/lmstudio.ts");
const [judge, show] = process.argv.slice(2), WRITER = process.env.MODEL ?? "qwen3:4b-instruct-2507-q4_K_M";
const casts = [
  [["Dorian", "tavern keeper, gambler who quit, genial, nosy, counts everything twice"], ["Mei", "ship's surgeon, exact, impatient, loyal once decided"], ["Oskar", "harbour guard, slow, suspicious, law-abiding, soft on children"]],
  [["Tilly", "sixteen, runaway, funny when frightened, trusts too fast"], ["Marcus", "retired judge, formal, lonely, disappointed in people"], ["June", "night radio host, dry, watchful, kind"]],
];
const scenes = [
  "Wren pays for everyone's supper with a heavy purse, laughs off a question about where the money came from, and gives the kitchen boy a silver coin.",
  "Wren arrives two hours late, soaked, with a bandaged hand, says it was nothing, and asks whether anybody came looking for them.",
  "Wren loses at cards on purpose to an old widow, badly enough that everybody at the table notices, and says nothing about it.",
  "A guard asks for Wren by name at the door. Wren says that Wren left yesterday. Afterwards Wren thanks everyone for not speaking up.",
];
const plain = "\n\nWrite one or two plain sentences.";
const ollama = async (prompt) => { try { return JSON.parse((await (await fetch("http://127.0.0.1:11434/api/generate", { method: "POST", body: JSON.stringify({ model: WRITER, prompt, format: "json", stream: false, options: { temperature: 0.4, num_ctx: 8192 } }) })).json()).response); } catch { return {}; } };
const ask = async (content) => {
  const r = await (await fetch("http://127.0.0.1:1234/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: judge, messages: withoutThinkingFirst([{ role: "user", content }], judge), temperature: 0, max_tokens: 700, reasoning_effort: "none" }) })).json();
  return r.choices?.[0]?.message?.content ?? "";
};
// MODEL=lmstudio: the judge's own model writes them too, to tell a weak idea from a weak model
const write = process.env.MODEL === "lmstudio" ? async (p) => { try { return JSON.parse((await ask(p)).match(/\{[\s\S]*\}/)[0]); } catch { return {}; } } : ollama;
const views = [];
for (const cast of casts) for (const scene of scenes) for (const [name, who] of cast) {
  const a = await write(`${name}: ${who}.\n\nWhat ${name} just saw:\n${scene}\n\nWhat does ${name} privately make of Wren after this? It must come from who ${name} is and what ${name} saw, and be something another person there might not think. It is an opinion and may be wrong.${plain}\nAnswer in JSON: {"view": "..."}`);
  views.push({ cast, scene, name, view: String(a.view ?? "") });
}
let right = 0, borne = 0;
for (const v of views) {
  const hidden = v.cast.reduce((t, [n]) => t.replaceAll(n, "X"), v.view);
  const who = await ask(`Three people saw this:\n${v.scene}\n\n${v.cast.map(([n, w]) => `- ${n}: ${w}`).join("\n")}\n\nOne of them thought: "${hidden}"\n\nWhich of the three is it most likely to be? Answer with the name only.`);
  const ok = await ask(`This happened:\n${v.scene}\n\nSomebody who saw it thought: "${hidden}"\n\nDoes the thought rest on what happened, without adding events that did not? An opinion or a guess about motives is fine. Answer yes or no only.`);
  v.guess = who.trim(); v.ok = /^\W*yes/i.test(ok);
  if (who.includes(v.name)) right++; if (v.ok) borne++;
  if (show) console.log(`${v.name} (judged ${v.guess}, ${v.ok ? "borne out" : "NOT borne out"}): ${v.view}`);
}
console.log(`${WRITER}: whose view it is was seen in ${right} of ${views.length} (a guess gets ${Math.round(views.length / 3)}); ${borne} of ${views.length} rest on the scene`);
