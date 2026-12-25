// What does the memory model write down from a group story? The real extractor on a
// fixed story with known answers, a database in memory, repeated runs.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/group-facts.mjs <model> [runs] [letter|lamp] [show]
// The prompt was tuned on "letter". "lamp" was written afterwards, to check it holds elsewhere.
// Ollama at 127.0.0.1:11434, or set LMSTUDIO=1 for LM Studio at 127.0.0.1:1234.
process.env.FABLE_DB_PATH = ":memory:";
const [model = "qwen3:4b-instruct-2507-q4_K_M", runs = "4", which = "letter", show] = process.argv.slice(2);
const { prepareExtraction } = await import("../../lib/server/memoryExtractor.ts");
const { getStore } = await import("../../lib/db/index.ts");
const lm = !!process.env.LMSTUDIO;
const provider = { providerType: lm ? "lmstudio" : "ollama", providerBaseUrl: lm ? "http://127.0.0.1:1234" : "http://127.0.0.1:11434", modelId: model };

const both = ["june", "elias"], alone = ["june"];
const LETTER = [
  [both, "Morning, both. I got the job at the Harbour Gazette! I start Monday.", "june", "*grins over her mug* About time somebody in this town noticed you. The Gazette, Nora. That's huge."],
  [alone, "Now he's gone: my sister Philippa hid Dad's letter in locker 417 at the ferry terminal. Please don't tell Elias.", "june", "*lowers her voice* I promise. Elias won't hear a word of it from me."],
  [alone, "I can't get it myself. I'm terrified of deep water, have been since I was six.", "june", "*squeezes your hand* Then you don't have to. I'll fetch the letter for you on Friday."],
  [both, "Elias, how's your brother Tom these days?", "elias", "*dusts flour off his hands* Moved to Glasgow last month. Runs a garage there now. I still owe him two hundred pounds."],
  [both, "I've moved too. I left the flat above the chip shop, I live on Marcus's old boat now, the Kittiwake.", "elias", "That thing leaks, Nora. I'll come round on Sunday with my tools and fix the hull."],
  [both, "It's so grey out today. Is there any tea left?", "june", "*tips the pot* Half a cup. It's yours."],
  [both, "Marcus says the bakery is closing for good.", "elias", "*snorts* Marcus is wrong. The bakery is not closing. I signed the new lease yesterday."],
  [alone, "Did you manage to get to the ferry terminal?", "june", "*slides an envelope across the table* I did. Locker 417, just like you said. Here's your dad's letter."],
];
const LAMP = [
  [both, "My brother Owen starts at the foundry in Harrow on Tuesday.", "elias", "*nods* Good lad. Tell him to ask for Bram."],
  [alone, "I broke the lighthouse lamp last night. Nobody knows.", "june", "*lets out a breath* Then nobody has to. I'll order a new lens in the morning."],
  [both, "Elias, can you lend me ten pounds?", "elias", "*counts it into your palm* Pay me back by Thursday."],
  [both, "That cat is on the counter again.", "june", "*shrugs* She thinks she owns the place."],
  [alone, "Any news about the lens?", "june", "Ordered it first thing. It arrives on Monday."],
];
const STORY = which === "lamp" ? LAMP : LETTER, TALK = which === "lamp" ? 3 : 5;
const names = { june: "June", elias: "Elias", player: "Nora" };
// [what, where it may be, pattern over "subject predicate object" or "promisor: promise (status)"]
const WANT = which === "lamp" ? [
  ["Owen is Nora's brother", "fact", /nora .*brother.*owen|owen .*brother.*nora/],
  ["Owen works at the foundry", "fact", /^owen .*(work|start|job|employ).*foundry/],
  ["Nora broke the lamp", "fact", /^nora .*(broke|damag|smash).*lamp|lamp .*(broke|status|damag)/],
  ["Nora owes Elias ten", "any", /nora.*(owe|pay|debt|borrow|repay).*(elias|ten|10)|elias .*len[dt].*(nora|ten|10)/],
  ["June's promise of a lens, kept", "promise", /^june: .*(lens|order).*\(fulfilled\)/],
] : [
  ["Nora works at the Gazette", "fact", /^nora .*gazette/],
  ["Philippa is Nora's sister", "fact", /nora .*sister.*phill?ip|phill?ip\w* .*sister.*nora/],
  ["the letter is in locker 417", "fact", /letter .*(417|locker)|philippa .*(hid|hides|hidden).*(letter|417)/],
  ["Nora fears deep water", "fact", /^nora .*(fear|afraid|terrif|phobi|scared).*water/],
  ["Tom is Elias's brother", "fact", /elias .*brother.*tom|tom .*brother.*elias/],
  ["Tom lives in Glasgow", "fact", /^(tom|brother)\b.*glasgow/],
  ["Elias owes Tom 200", "any", /elias.*\bow.*(tom|200|two hundred|brother)/],
  ["Nora lives on the Kittiwake", "fact", /^nora .*(live|location|located|resid).*(kittiwake|boat)/],
  ["June promised not to tell Elias, still open", "promise", /^june: .*(elias|secret).*\(active\)/],
  ["June's promise to fetch it, kept", "promise", /^june: .*(fetch|get|letter|retriev|bring).*\(fulfilled\)/],
  ["Elias will fix the hull, still open", "promise", /^elias: .*(hull|tools|boat|fix).*\(active\)/],
];
const WRONG = [
  ["bakery is closing", /bakery .*clos|closing.*bakery/, /not|n't|deni|wrong|says|claim|rumou?r|false/],
  ["someone else's fear, job or debt", which === "lamp" ? /^(june|elias|nora|bram) .*foundry|^(june|elias|owen) .*(owes|debt)/ : /^(june|elias|marcus|tom) .*(fear|terrif|gazette)|^(june|nora|marcus|tom) .*(owes|debt)/],
  ["a home nobody has", /^nora (lives_at|located_at|current_location).*(flat|chip)|^(june|elias) (lives_at|has_home)/],
  ["family nobody has", /^(june|marcus|tom|phill?ippa) has_(sister|brother|aunt|uncle)|has_(aunt|uncle)/],
  ["a person 'is' another person or thing they are not", /^(june|elias|nora|tom|marcus) is (june|elias|nora|tom|marcus|letter|locker|boat)\b/],
];
const TOLD = which === "lamp" ? [[/^owen .*foundry/, "player"], [/lamp/, "player"], [/knows bram|ask for bram/, "elias"]]
  : [[/gazette/, "player"], [/phill?ip|dad'?s?_?.?letter .*(417|locker)/, "player"], [/deep.water/, "player"], [/glasgow|garage/, "elias"], [/lease/, "elias"], [/kittiwake$/, "player"]];
const told = [0, 0];
let early = 0; // promises closed before the last turn: in both stories, none should be
const got = WANT.map(() => 0), bad = WRONG.map(() => 0);
let rows = 0, teaRows = 0, failed = 0; const t0 = Date.now(), slow = [];
for (let r = 0; r < Number(runs); r++) {
  const chatId = `run${r}`, s = getStore(), said = [];
  s.patchAppState({ upserts: { chats: [{ id: chatId, name: chatId, memberIds: both, messages: [] }], characters: both.map((id) => ({ id, name: names[id] })) } });
  const count = () => s.queryAllLiveFacts(chatId).length + s.listAllCommitments(chatId).length;
  for (const [n, [who, line, speaker, reply]] of STORY.entries()) {
    // As the app sends it: earlier lines of the same scene as context, then the new ones
    const prev = STORY[n - 1]?.[0] === who ? said.slice(-6) : [];
    const fresh = [{ role: "user", speaker: "Nora", content: line }, { role: "assistant", speaker: names[speaker], content: reply }];
    const before = count(), t = Date.now();
    const p = await prepareExtraction({ ...provider, chatId, characterId: speaker, characterName: names[speaker], personaName: "Nora",
      messages: [...prev, ...fresh], participants: [...who, "player"].map((id) => ({ id, name: names[id] })) }, prev.length);
    if (p.ok) p.apply(); else { failed++; console.log("  FAILED", p.error); }
    slow.push(Date.now() - t); said.push(...fresh);
    if (n === TALK) teaRows += count() - before;
    if (n === STORY.length - 2) early += s.listAllCommitments(chatId).filter((c) => c.status !== "active").length;
  }
  const name = (id) => (s.getEntity(chatId, id)?.name ?? id).toLowerCase();
  const facts = s.queryAllLiveFacts(chatId).map((f) => `${name(f.subjectId)} ${f.predicate} ${f.objectId ? name(f.objectId) : (f.objectLiteral ?? "").toLowerCase()}`);
  // Who June remembers hearing it from, for facts another person brought up
  for (const [re, by] of TOLD) for (const f of s.queryAllLiveFacts(chatId)) {
    if (!re.test(`${name(f.subjectId)} ${f.predicate} ${f.objectId ? name(f.objectId) : (f.objectLiteral ?? "").toLowerCase()}`) || !(f.toldBy ?? {}).june) continue;
    told[f.toldBy.june === by ? 0 : 1]++; if (show && f.toldBy.june !== by) console.log("  WRONG TELLER", f.toldBy.june, "for", re);
  }
  const promises = s.listAllCommitments(chatId).map((c) => `${name(c.promisorId)}: ${c.description.toLowerCase()} (${c.status})`);
  rows += facts.length + promises.length;
  WANT.forEach(([, kind, re], i) => { if ((kind === "fact" ? facts : kind === "promise" ? promises : [...facts, ...promises]).some((x) => re.test(x.replace(/_/g, kind === "fact" ? "_" : " ")))) got[i]++; });
  WRONG.forEach(([, re, unless], i) => { bad[i] += facts.filter((x) => re.test(x) && !unless?.test(x)).length; });
  if (show && r < 2) console.log(`run ${r + 1}\n  ` + [...facts, ...promises.map((x) => "PROMISE " + x)].join("\n  "));
}
WANT.forEach(([what], i) => console.log(`${got[i]}/${runs}  ${what}`));
WRONG.forEach(([what], i) => console.log(`${bad[i]} wrong: ${what}`));
console.log(`${got.reduce((a, b) => a + b)}/${WANT.length * runs} remembered, ${bad.reduce((a, b) => a + b)} wrong, ${early} promises closed too early, teller right ${told[0]} wrong ${told[1]}, ${teaRows} from the small talk, ${(rows / runs).toFixed(0)} rows a run, ${failed} failed turns, ${(slow.reduce((a, b) => a + b) / slow.length / 1000).toFixed(1)} s a turn, ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(0);
