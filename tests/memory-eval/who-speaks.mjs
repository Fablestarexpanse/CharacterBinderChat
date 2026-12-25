// Who answers a line in a group chat? Compares ways of choosing, offline: no model, no server.
//   node --import ./tests/unit/loader.mjs tests/memory-eval/who-speaks.mjs [2] [show]
// Two scene sets (the second with `2`) were written and labelled before any result was seen, by
// agents who had not seen the rules. Do not tune a rule on them and quote the score as new.
import { readFileSync } from "node:fs";
const { spokenTo, carriesOnWith, alsoSpokenTo } = await import("../../lib/chat/speaker.ts");

const { casts, scenes } = JSON.parse(readFileSync(new URL(process.argv.includes("2") ? "./who-speaks-scenes-2.json" : "./who-speaks-scenes.json", import.meta.url), "utf8"));
const show = process.argv.includes("show");

const rotate = (s) => {
  const last = s.history.findLast((l) => s.present.includes(l.who))?.who;
  return s.present[(s.present.indexOf(last) + 1) % s.present.length];
};
/** Up to December 2026: the first name in the line. */
const firstName = (s) => {
  let best = Infinity, who;
  for (const p of s.people) {
    const at = s.line.toLowerCase().search(new RegExp(`(?<![\\p{L}\\p{N}])(${p.name.toLowerCase()}|${p.name.toLowerCase().split(" ")[0]})(?![\\p{L}\\p{N}])`, "u"));
    if (at !== -1 && at < best) { best = at; who = p.id; }
  }
  return who;
};
const address = (s) => {
  const last = s.history.findLast((l) => s.present.includes(l.who))?.who;
  const from = s.present.indexOf(last);
  const order = s.present.map((_, i) => s.present[(Math.max(from, 0) + i) % s.present.length]);
  return spokenTo(s.line, s.people, order);
};

const STOP = new Set(("the a an and or but if so to of in on at by for from with without into over under up down out off about as is are was were be been being am do does did done have has had having i you he she it we they me him her us them my your his its our their this that these those there here who what where when why how which not no yes can could will would should may might must just only very too then than now all any some one two more most much many like know think say said get got go going come came make made take took see look tell ask want need back still even never always before after again own other every people person thing things something anything nothing someone everyone good well right time day way let us old new keep").split(" "));
const stem = (w) => w.replace(/'s$/, "").replace(/(?:ing|ed|es|s)$/, "");
const words = (t) => new Set((t.toLowerCase().match(/[\p{L}']+/gu) ?? []).filter((w) => w.length > 2 && !STOP.has(w)).map(stem));
/** The one member whose card shares most words with the line, words on several cards aside. */
const card = (s, least) => {
  const names = words(s.people.map((p) => p.name).join(" "));
  const cards = s.people.map((p) => words([p.description, p.personality, ...(p.tags ?? [])].join(" ")));
  const score = s.people.map((p, i) => [p.id, [...words(s.line)].filter((w) => !names.has(w) && cards[i].has(w) && cards.filter((c) => c.has(w)).length === 1).length]);
  score.sort((a, b) => b[1] - a[1]);
  return score[0][1] >= least && score[0][1] > (score[1]?.[1] ?? 0) ? score[0][0] : undefined;
};
/** "What did you do then?" goes to whoever spoke last, unless it is said to everyone. */
const followUp = (s) => /\byou(?:r|rs|'re|'ve|'ll|'d)?\b/i.test(s.line) &&
  !/\b(?:you (?:two|three|both|all|guys|lot)|both of you|all of you|any of you|either of you|one of you|everyone|everybody|anyone|anybody|who|y'all)\b/i.test(s.line)
  ? s.history.findLast((l) => s.present.includes(l.who))?.who : undefined;

const carryOn = (s) => carriesOnWith(s.line, s.history.filter((l) => s.present.includes(l.who)));

const RULES = {
  "today (first name, turns)": (s) => firstName(s) ?? rotate(s),
  "who is spoken to, turns": (s) => address(s) ?? rotate(s),
  "+ carries on": (s) => address(s) ?? carryOn(s) ?? rotate(s),
  "+ carries on, then card (2)": (s) => address(s) ?? carryOn(s) ?? card(s, 2) ?? rotate(s),
  "+ card (2), then carries on": (s) => address(s) ?? card(s, 2) ?? carryOn(s) ?? rotate(s),
  "always the last speaker": (s) => address(s) ?? s.history.findLast((l) => s.present.includes(l.who)).who,
  "+ card match (1 word)": (s) => address(s) ?? card(s, 1) ?? rotate(s),
  "+ card match (2 words)": (s) => address(s) ?? card(s, 2) ?? rotate(s),
  "+ follow-up": (s) => address(s) ?? followUp(s) ?? rotate(s),
  "+ follow-up, then card (1)": (s) => address(s) ?? followUp(s) ?? card(s, 1) ?? rotate(s),
  "+ card (2), then follow-up": (s) => address(s) ?? card(s, 2) ?? followUp(s) ?? rotate(s),
};

const kinds = ["addressed", "topic", "follow-up"]; // in "open" scenes any answer is right
const ready = scenes.map((s) => {
  const members = casts.find((c) => c.id === s.cast).members;
  return { ...s, people: s.present.map((id) => members.find((m) => m.id === id)) };
});
const width = Math.max(...Object.keys(RULES).map((r) => r.length));
console.log("".padEnd(width), ...kinds.map((k) => k.padStart(10)), "all".padStart(10), " same speaker again in open scenes");
for (const [name, rule] of Object.entries(RULES)) {
  const right = (k) => ready.filter((s) => s.kind === k && s.expect.includes(rule(s))).length;
  const n = (k) => ready.filter((s) => s.kind === k).length;
  const cols = kinds.map((k) => `${right(k)}/${n(k)}`);
  const open = ready.filter((s) => s.kind === "open");
  const again = open.filter((s) => rule(s) === s.history.findLast((l) => s.present.includes(l.who))?.who).length;
  cols.push(`${kinds.reduce((t, k) => t + right(k), 0)}/${kinds.reduce((t, k) => t + n(k), 0)}`);
  console.log(name.padEnd(width), ...cols.map((c) => c.padStart(10)), ` ${again}/${open.length}`);
  if (show) for (const s of ready) if (s.kind !== "open" && !s.expect.includes(rule(s))) console.log(`    ${s.id} [${s.kind}] ${JSON.stringify(s.line)} wanted ${s.expect}, got ${rule(s)}`);
}

// "Second reply": should fire for lines said to several people, never for a line said to one
const second = ready.map((s) => [s, alsoSpokenTo(s.line, s.people, s.present, RULES["+ carries on"](s))]).filter(([, who]) => who);
const one = second.filter(([s]) => s.expect.length === 1);
console.log(`\nsecond reply: ${second.length} of ${ready.length} lines (open ${second.filter(([s]) => s.kind === "open").length}/18), ${one.length} of them said to one person`);
if (show) for (const [s, who] of second) console.log(`    ${s.id} [${s.kind}] ${JSON.stringify(s.line)} also ${who}`);
