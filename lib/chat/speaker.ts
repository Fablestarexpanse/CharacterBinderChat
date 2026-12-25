// ─── Who a line in a group is spoken to ───────────────────────────────────────
// Pure text rules, no model call. Measured against scenes labelled by hand in
// tests/memory-eval/who-speaks.mjs: run it after changing anything here.

export interface Person { id: string; name: string }

interface Mention { id: string; at: number; end: number; role: "called" | "turnedTo" | "object" | "plain"; sure: boolean }

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Something that can stand right before a name you call out: "Hey June", "Thanks, Elias". */
const OPENER = /(?:^|[.!?…\n"“”*:;—–(]|\b(?:hey|hi|hello|ok|okay|so|and|but|well|thanks|thank you|please|yes|yeah|no|oh|sorry|listen|look|alright|right|now|then|good (?:morning|evening|night|afternoon)|morning|evening)\b,?)\s*$/i;
/** What follows a name that starts a line with no comma: "june what do you think". */
const ASKS = /^\s+(?:what|where|who|why|how|when|which|can|could|would|will you|do you|did you|are you|were you|have you|you|your|please|tell|come|look|give|help|don't|let's)\b/i;
/** Words that can stand before a name at the end of a line with no comma: "what do you think june". */
const TRAILS = /\b(?:think|know|say|mean|doing|going|there|it|that|this|you|up|now|here|ready|okay|ok|right|thanks|please|then|too|first)\s+$/i;
/** Narration that faces someone: "*I turn to June*", "*hands Elias the lamp*". */
const FACES = /\b(?:(?:turn|look|glance|nod|smile|grin|wave|point|gesture|lean|speak|call|shout|whisper|mutter|say|walk|step|go|move|head|stare|gaze|reach|bow|hold)\w*\s+(?:[\w']+\s+){0,4}?(?:to|at|toward|towards|for)|(?:ask|tell|hand|pass|offer|give|touch|hug|face|nudge|pull|grab|kiss|poke|thank|eye|study|catch|squeeze|join|toss|throw|show|meet)\w*)\s+$/i;
/** Asking for something to be done to someone: "tell Elias what happened". */
const DO_TO = /\b(?:tell|ask|show|help|give|bring|let|get|find|follow|warn|watch|remind|hand|pass|take|keep|call|leave|wake|trust|believe|see|seen|know|heard|like|about|with|for|to|from|of|behind|than)\s+$/i;
const NARRATED = /\bi\s+(?!will\b|would\b|can\b|could\b|should\b|want\b|need\b|think\b|told\b|asked\b|gave\b|saw\b)[^.!?"“”]*$/i;
const COURTESY = /^[^\p{L}]*(?:thanks|thank you|sorry|good (?:morning|evening|night)|hi|hello)?[^\p{L}]*$/iu;

/** Titles people use as a name ("Captain, …"), though in lower case they are plain words ("my brother"). */
const RANK = /^(?:captain|deputy|sheriff|doc|doctor|professor|prof|chef|brother|sister|father|mother|king|queen|prince|princess|lord|lady|baron|sergeant|officer|major|colonel|general|commander|magister|master|mistress|uncle|aunt|old|little|big|young)$/i;
const HONORIFIC = /^(?:mr|mrs|ms|miss|dr|sir|the|of|de|von|van|la|le)\.?$/i;

function mentions(text: string, people: Person[]): Mention[] {
  const found: Mention[] = [];
  for (const { id, name } of people) {
    const parts = name.trim().split(/\s+/).filter((w) => !HONORIFIC.test(w))
      .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, "")).filter(Boolean); // Teodor "Teddy" Brandt
    if (parts.length === 0) continue;
    // A surname two of them share names neither of them
    const shared = (w: string) => people.some((p) => p.id !== id && p.name.toLowerCase().split(/\s+/).includes(w.toLowerCase()));
    const known = parts.filter((w, i) => i === 0 || !shared(w)).map(esc).join("|");
    // Any part of the name, as a whole word: "Deputy Reyes", "Mr Mansour". "Junebug" is not June
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:mr|mrs|ms|miss|dr|${parts.map(esc).join("|")})\\.?\\s+)*(?:${known})(?![\\p{L}\\p{N}])`, "giu");
    const given = (parts.find((w) => !RANK.test(w)) ?? parts[0]).toLowerCase();
    for (const m of text.matchAll(re)) {
      const sure = m[0].toLowerCase().includes(given) || /\p{Lu}/u.test(m[0]);
      found.push({ id, at: m.index, end: m.index + m[0].length, role: "plain", sure });
    }
  }
  found.sort((a, b) => a.at - b.at);
  // Backwards, so "June and Elias, come here" can see that Elias is called
  for (let i = found.length - 1; i >= 0; i--) {
    const m = found[i], next = found[i + 1];
    const before = text.slice(0, m.at), after = text.slice(m.end);
    const clause = before.slice(Math.max(...[".", "!", "?", "\n"].map((c) => before.lastIndexOf(c))) + 1);
    const inStars = (before.match(/\*/g)?.length ?? 0) % 2 === 1;
    const closes = /^\s*(?:[.?!…"”*]|$)/.test(after);
    if (inStars || (NARRATED.test(clause) && FACES.test(before))) {
      m.role = FACES.test(before) || (inStars && /\b(?:to|at|towards?|in front of|beside|next to)\s+$/i.test(before)) ? "turnedTo" : "plain";
    } else if (
      (OPENER.test(before) && (/^\s*(?:[,.!?:…—–"”]|-\s|$)/.test(after) || ASKS.test(after))) ||
      (/,\s*$/.test(before) && closes) ||
      (/\byou,\s*$/i.test(before) && /^,/.test(after)) ||
      (closes && /\byou\b/i.test(clause) && TRAILS.test(before)) ||
      (OPENER.test(before) && next?.role === "called" && /^\s*(?:and|,|&)\s*$/i.test(text.slice(m.end, next.at)))
    ) m.role = "called";
    else if (DO_TO.test(before) || /^['’]s\b/.test(after)) m.role = "object";
  }
  // "Elias, June, did you go in?" calls June too
  found.forEach((m, i) => {
    const prev = found[i - 1];
    if (prev?.role === "called" && /^\s*(?:,|and|&)\s*$/i.test(text.slice(prev.end, m.at)) && /^\s*[,?!:]/.test(text.slice(m.end))) m.role = "called";
  });
  // Other parts of a name are often plain words in lower case: "up the hill" is not
  // Rose Hill. They count only when called out: "hi teddy", "captain, look".
  return found.filter((m) => m.sure || m.role === "called");
}

/**
 * Who a line speaks to, from the names in it, or undefined when it names nobody.
 * Someone called by name comes first, then whoever you turn to in narration.
 * A person only talked about ("June, tell Elias", "do you trust Elias?") does not
 * answer for it: `turn` lists the others in the order they would speak.
 */
export function spokenTo(text: string, people: Person[], turn: string[]): string | undefined {
  const all = mentions(text, people);
  if (all.length === 0) return undefined;

  const called = all.filter((m) => m.role === "called");
  if (called.length > 0) {
    const said = (i: number) => text.slice(called[i].end, called[i + 1]?.at ?? text.length);
    // "Thanks, June. Elias, get the door": the thanks can wait
    const asked = called.findIndex((_, i) => said(i).includes("?"));
    const real = called.findIndex((_, i) => !COURTESY.test(said(i)));
    return called[Math.max(0, asked !== -1 ? asked : real)].id;
  }
  const faced = all.findLast((m) => m.role === "turnedTo");
  if (faced) return faced.id;

  const second = /\byou(?:r|rs|'re|'ve|'ll|'d)?\b/i.test(text);
  const plain = all.find((m) => m.role === "plain");
  if (plain && !second) return plain.id;
  return turn.find((id) => !all.some((m) => m.id === id)) ?? all[0].id;
}

const ALOUD = (text: string) => text.replace(/\*[^*]*\*/g, " ").trim();
/** Said to the room, or about what everyone does next. */
const TO_ALL = /\b(?:everyone|everybody|anyone|anybody|someone|somebody|we|we're|we'll|we've|us|our|let's|you (?:two|three|four|both|all|guys|lot)|(?:both|all|any|either|one|each) of (?:you|them)|y'all|all|folks|who's (?:in|up|with|coming|first))\b/i;
/** Points back at what was just said, or at the person who said it. */
const POINTS_BACK = /\b(?:you|your|yours|you're|you've|you'll|you'd|it|it's|that|that's|he|she|they|him|her|them|his|their|then)\b/i;
const MAX_WORDS = 16;
/** Said to more than one person by its wording. Narrower than TO_ALL: "we should go" asks nobody in particular. */
const TO_SEVERAL = /\b(?:you (?:two|three|four|both|all|guys|lot)|(?:both|all|any|either|each) of you|(?<!\b(?:to|for|with|than|like) )every(?:one|body)|any(?:one|body) (?:here|of you|else)|y'all)\b/i;

/**
 * Who a line that names nobody carries on with: a short line pointing back at what
 * was just said belongs to whoever said it. `lines` are the characters' lines, oldest
 * first. Someone who only did something ("*pours the tea*") did not say it.
 */
export function carriesOnWith(text: string, lines: Array<{ who: string; text: string }>): string | undefined {
  const said = ALOUD(text.replace(/’/g, "'"));
  const count = said.match(/[\p{L}\p{N}']+/gu)?.length ?? 0;
  if (count === 0 || count > MAX_WORDS || TO_ALL.test(said)) return undefined;
  if (!POINTS_BACK.test(said) && !said.includes("?")) return undefined;
  return (lines.findLast((l) => ALOUD(l.text)) ?? lines.at(-1))?.who;
}

/**
 * Who else may answer after `first`, when a line is said to more than one person:
 * the other one called by name, or the next in turn for "did either of you…".
 * Undefined for a line said to one person or to nobody in particular.
 */
export function alsoSpokenTo(text: string, people: Person[], turn: string[], first: string): string | undefined {
  const called = mentions(text, people).filter((m) => m.role === "called");
  const other = called.find((m) => m.id !== first);
  if (other) return other.id;
  return called.length === 0 && TO_SEVERAL.test(ALOUD(text.replace(/’/g, "'"))) ? turn.find((id) => id !== first) : undefined;
}
