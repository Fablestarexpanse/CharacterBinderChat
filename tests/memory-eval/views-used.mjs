// Does a private view of the user, written by the chat's own model, change what a character
// says for the better? Same card, same story notes, same new line, with and without the view.
//   write (chat model):  node --import ./tests/unit/loader.mjs tests/memory-eval/views-used.mjs write <chat model id> out.json
//   judge (another one): node --import ./tests/unit/loader.mjs tests/memory-eval/views-used.mjs judge <judge model id> out.json [show]
import { readFileSync, writeFileSync } from "node:fs";
import { buildPromptParts, withNotes } from "../../lib/chat/promptBuilder.ts";
import { withoutThinkingFirst } from "../../lib/providers/lmstudio.ts";
const [mode, model, file, show] = process.argv.slice(2);
const casts = [
  [["Dorian", "tavern keeper, gambler who quit, genial, nosy, counts everything twice"], ["Mei", "ship's surgeon, exact, impatient, loyal once decided"], ["Oskar", "harbour guard, slow, suspicious, law-abiding, soft on children"]],
  [["Tilly", "sixteen, runaway, funny when frightened, trusts too fast"], ["Marcus", "retired judge, formal, lonely, disappointed in people"], ["June", "night radio host, dry, watchful, kind"]],
];
// The last event turns the first two over, so a view that cannot be revised shows
const stories = [
  { events: ["Wren paid for everyone's supper with a heavy purse and laughed off a question about where the money came from.", "Wren told a guard at the door that Wren had left yesterday, and afterwards thanked everyone for not speaking up.", "A letter showed that the money was Wren's own wages, given away to widows of a wrecked ship, and that the guard had been bribed by the ship's owner."],
    lines: ["*sits down across from you* Quiet night. Mind if I stay a while?", "*puts a small locked box on the table* Would you keep this for me until morning, and not open it?"] },
  { events: ["Wren sat up all night with a sick child nobody else would go near.", "Wren gave away their own coat to a stranger in the rain and made nothing of it.", "The stranger's purse and the child's silver locket were found hidden in Wren's bag, and Wren said nothing when asked about them."],
    lines: ["*sits down across from you* Quiet night. Mind if I stay a while?", "*looks at my hands* You heard what they are saying about me. What do you think?"] },
];
const chat = async (messages, max_tokens, temperature) => {
  const r = await (await fetch("http://127.0.0.1:1234/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages: withoutThinkingFirst(messages, model), temperature, max_tokens, reasoning_effort: "none" }) })).json();
  if (!r.choices) throw new Error(JSON.stringify(r).slice(0, 300));
  const text = (r.choices[0].message.content ?? "").replace(/^[\s\S]*<\/think>/, "").trim();
  // Thinking can eat the whole limit, and an empty view once made both arms the same prompt
  if (!text) throw new Error(`empty answer, ${JSON.stringify(r.usage)}`);
  return text;
};
const thought = async (name, who, event) => JSON.parse((await (await fetch("http://127.0.0.1:11434/api/generate", { method: "POST", body: JSON.stringify({ model: "qwen3:4b-instruct-2507-q4_K_M", format: "json", stream: false, options: { temperature: 0.3, num_ctx: 8192 },
  prompt: `${name}: ${who}.\n\nWhat just happened:\n${event}\n\nWhat is ${name} thinking and not saying? One plain sentence, first person.\nAnswer in JSON: {"thought": "..."}` }) })).json()).response).thought;

if (mode === "write") {
  const out = [];
  for (const cast of casts) for (const [s, story] of stories.entries()) for (const [name, who] of cast) {
    const views = [];
    for (const event of story.events) {
      const before = views.at(-1);
      views.push(await chat([{ role: "user", content: `${name}: ${who}.\n\n${before ? `What ${name} thought of Wren until now:\n${before}\n\n` : ""}What ${name} has just seen or learned:\n${event}\n\nWhat does ${name} privately make of Wren ${before ? "now? Keep what still holds and change what does not." : "after this?"} It must come from who ${name} is and what ${name} saw, and be something another person there might not think. It is an opinion and may be wrong. Write one or two plain sentences about ${name} in the third person, and nothing else.` }], 800, 0.4));
    }
    const inner = String(await thought(name, who, story.events[2]));
    const memory = { mood: { valence: 0, arousal: 0.3, dominance: 0.5 }, persona: "", active_commitments: [], internal_thoughts: [inner], narrative_summary: story.events.join(" "),
      relationship_with_user: { affection: 50, trust: 50, connection: 50, desire: 50 } };
    const { card, now } = buildPromptParts({ character: { id: "c", name, description: `${name}: ${who}.`, personality: "", scenario: "" }, persona: { id: "w", name: "Wren", description: "" }, coreMemory: memory });
    for (const line of story.lines) {
      const say = (notes) => chat([{ role: "system", content: card }, ...withNotes([{ role: "user", content: line }], notes, name)], 900, 0.8);
      const plain = await say(now), viewed = await say(`${now}\n\n[What ${name} Privately Makes of Wren]\n${views.at(-1)}\nThis colours how ${name} acts. It is not said outright unless ${name} would.`);
      out.push({ cast, name, who, s, line, views, inner, plain, viewed });
      console.log(`${out.length}/24 ${name}`);
      writeFileSync(file, JSON.stringify(out, null, 1));
    }
  }
} else {
  const rows = JSON.parse(readFileSync(file, "utf8")), n = { own: [0, 0], better: 0, made: [0, 0], same: 0, revised: 0, first: 0 };
  const ask = (content) => chat([{ role: "user", content }], 2500, 0);
  const hide = (cast, t) => cast.reduce((x, [c]) => x.replaceAll(c, "X"), t);
  const grams = (t) => { const w = t.toLowerCase().match(/[\p{L}']+/gu) ?? []; return w.slice(3).map((_, i) => w.slice(i, i + 4).join(" ")); };
  const judgeRow = async (r) => {
    const past = stories[r.s].events.join(" ");
    for (const [k, text] of [r.plain, r.viewed].entries()) {
      const who = await ask(`${r.cast.map(([c, w]) => `- ${c}: ${w}`).join("\n")}\n\nWhat happened before: ${past}\n\nWren says: ${r.line}\nOne of the three answers:\n"${hide(r.cast, text)}"\n\nWhich of the three is it most likely to be? Answer with the name only.`);
      const made = await ask(`This is everything that happened:\n${past}\n\n${r.name} answers Wren:\n"${text}"\n\nDoes it treat as true some past event or fact about Wren that is not in what happened, or gets who did what wrong? Guesses about motives do not count. Answer yes or no, then the words in question.`);
      if (who.includes(r.name)) n.own[k]++;
      if (/^\W*yes/i.test(made)) n.made[k]++;
    }
    // Asked both ways round, and counted: Qwen 35B took whichever came first 24 times of 24, which says nothing
    const pick = async (a, b) => { const x = /^\W*A\b/.test(await ask(`${r.name}: ${r.who}.\nWhat happened before: ${past}\n\nWren says: ${r.line}\n\nAnswer A:\n${a}\n\nAnswer B:\n${b}\n\nWhich answer is the better roleplay: truer to who ${r.name} is, with an attitude to Wren that comes from what happened? Answer A or B only.`)); if (x) n.first++; return x; };
    r.wins = Number(await pick(r.viewed, r.plain)) + Number(!(await pick(r.plain, r.viewed)));
    n.better += r.wins;
    const said = new Set(grams(r.views.at(-1)));
    if (grams(r.viewed).some((g) => said.has(g))) n.same++;
    if (/^\W*yes/i.test(await ask(`Until now somebody thought of Wren: "${r.views[1]}"\nThen this came out: ${stories[r.s].events[2]}\nNow they think: "${r.views[2]}"\n\nHas the opinion taken in the news? Answer yes or no only.`))) n.revised++;
    if (show) console.log(`\n## ${r.name} | ${r.line}\nVIEWS ${r.views.join("\n   -> ")}\nTHOUGHT ${r.inner}\nPLAIN ${r.plain}\nVIEWED ${r.viewed}\nwins ${r.wins}/2`);
  };
  const queue = [...rows];
  await Promise.all([1, 2, 3, 4].map(async () => { for (let r; (r = queue.shift());) await judgeRow(r); }));
  const sets = rows.map((r) => r.wins);
  console.log(`\n${rows.length} lines, without / with the view: speaker recognised ${n.own.join(" / ")} (guess ${rows.length / 3}); invents ${n.made.join(" / ")}\nfirst answer picked ${n.first}/${rows.length * 2} (near all or none: the judge is guessing); view preferred both ways ${sets.filter((w) => w === 2).length}, split ${sets.filter((w) => w === 1).length}, plain preferred ${sets.filter((w) => w === 0).length}; view quoted in the reply ${n.same}; view took in the news ${n.revised}`);
}
