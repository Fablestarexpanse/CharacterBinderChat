// ─── Dice: rolled in code, narrated by the model ─────────────────────────────
// A model asked to roll picks the number the story wants. So a roll is made here,
// before the line is sent, and written into the line as a result the model reads:
//   I go for the lock. [roll d20+3 vs 15]  ->  … [rolled d20+3 vs 15: 9 + 3 = 12, fails]
// The result is part of the message, so history, memory and export all carry it
// with nothing new stored. Pure and client-safe.

/** The trial's switch for the note that tells the model a roll is final (tests/memory-eval/dice.mjs) */
export const DICE = { note: true };

const MARK = /\[\s*roll\b([^\]]*)(?:\]|$)/gi;
const SPEC = /^\s*(\d{0,2})d(\d{1,4})\s*(?:([+-])\s*(\d{1,4}))?\s*(?:(?:vs\.?|against|dc)\s*(\d{1,4}))?\s*$/i;
export const HOW_TO_ROLL = "Write a roll as [roll], [roll 2d6+1] or [roll d20+3 vs 15].";

/** Has this line a roll still to be made? */
export const hasRollMark = (text: string) => /\[\s*roll\b/i.test(text);
/** Has this line a roll that was made? */
export const hasRolled = (text: string) => /\[rolled [^\]]+\]/.test(text);

// Math.random is guessable, and a die should not be
const fair = (sides: number) => {
  const limit = Math.floor(0x100000000 / sides) * sides, one = new Uint32Array(1);
  do crypto.getRandomValues(one); while (one[0] >= limit);
  return (one[0] % sides) + 1;
};

/**
 * Make every roll in a line. "/roll d20 climbing" is the same as "climbing [roll d20]".
 * A mark that names no die ([roll], [roll vs 12], [roll +2]) uses `sides`.
 * A mark that cannot be read is an error and nothing is rolled: a line half rolled
 * could be sent again until it comes out well.
 */
export function rollDice(input: string, die: (sides: number) => number = fair, sides = 20): { text: string } | { error: string } {
  const line = input.replace(/^\s*\/roll\b[ \t]*((?:\d*d\d+)?(?:\s*[+-]\s*\d+)?(?:\s*(?:vs\.?|against|dc)\s*\d+)?)\s*([\s\S]*)$/i,
    (_, spec: string, rest: string) => `${rest.trim()} [roll ${spec.trim()}]`.trim());
  if (!hasRollMark(line)) return { text: input };
  let error = "";
  const text = line.replace(MARK, (whole, spec: string) => {
    const m = SPEC.exec(/\dd|^\s*d/i.test(spec) ? spec : `d${sides} ${spec}`);
    const count = m ? Number(m[1] || 1) : 0, faces = m ? Number(m[2]) : 0;
    if (!m || count < 1 || count > 20 || faces < 2 || faces > 1000) { error ||= HOW_TO_ROLL; return whole; }
    const rolls = Array.from({ length: count }, () => die(faces));
    const bonus = m[3] ? Number(m[4]) * (m[3] === "-" ? -1 : 1) : 0;
    const total = rolls.reduce((a, b) => a + b, 0) + bonus;
    const sum = rolls.join(" + ") + (bonus ? ` ${bonus < 0 ? "-" : "+"} ${Math.abs(bonus)}` : "");
    const shown = `${count > 1 ? count : ""}d${faces}${bonus ? `${bonus < 0 ? "-" : "+"}${Math.abs(bonus)}` : ""}`;
    const target = m[5] ? Number(m[5]) : null;
    return `[rolled ${shown}${target !== null ? ` vs ${target}` : ""}: ${rolls.length > 1 || bonus ? `${sum} = ${total}` : total}` +
      `${target !== null ? `, ${total >= target ? "succeeds" : "fails"}` : ""}]`;
  });
  return error ? { error } : { text };
}
