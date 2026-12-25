NEXT: Phase 2 is built and checked, on real models too (not yet the app's own memory model, Qwen3 4B, which is not installed here). Stop for review. Open questions for Ronan are at the end.

# Phase 2 · what a character may know (24 December 2026)

Checkpoint 2 of `docs/cognition-gate-a.md`. Before this, only extracted facts were kept to the people who were there. The transcript, lore, recall query, scenes, understandings, nicknames, promises and entity names of a private scene all reached everyone.

## Rule

A character draws only on lines they were present for and memories they witnessed or were told. The filter runs **before** any window or limit is cut. The transcript, the inspector, pictures and comic pages stay your own view and see everything.

## How

- `lib/chat/attendance.ts`: `visibleTo(chat, characterId)` is the chat as one character knows it. `assemblePrompt` takes history, the lore scan, the recall query and the reply channel from it, so Peek Prompt shows the same.
- `lib/db/audience.ts`: the one place that compares `known_to` lists. `[]` is everyone. `known_to` is new on entities, cards and commitments (facts had it).
- Asked to speak straight after a scene they missed, a character gets the editable `chat.missed-scene` line: something was said, they did not hear it. Without it they answered an old line as if it were new.
- The memory model is shown only names everyone present has heard. `EntityResolver` still knows them all, so a name that comes up again does not make a twin.
- Stat changes for a group member who was not in the scene are dropped.

## Decisions

- **Rows gain readers by being rewritten, not re-addressed.** Telling Elias something June knew writes a new fact for both and supersedes the old. Branches cut by row id, so changing `known_to` in place would have carried the telling into a branch made before it. Entities have no row number, so the snapshot keeps their lists (`marks.hidden`).
- **A private correction splits a belief.** June hears the new address, and Elias keeps the old one through a copy of that row that is his alone. Rejecting the correction in the inspector removes the copy again.
- **Promises and nicknames told later become a second row** for the newcomers, so nobody is shown one twice. A promise kept while someone is away stays open for them.
- **An understanding (reflection) belongs to the character who reached it.** Scenes belong to everyone who was in them.
- **What you type into memory by hand is known to everyone** and replaces every version. Locks and pins carry over when a fact spreads.
- **Lines and memories from before attendance was kept count as heard by all.** The audit suggested hiding them. That would have emptied every existing group chat, so they stay as they were.
- **A text or call to one person in a group is theirs alone**, wherever they are. In text mode the Reply row becomes Text: pick one person (also someone who is away) or Everyone here. The message says who can see it.

## Checked

- `tests/unit/visibility.test.mjs`, 16 tests on what is actually sent. Of the first 15, 14 fail on the commit before Phase 2 and the other pins direct chats and older groups.
- Unit suite 661 pass, 0 fail, 2 skipped (python3 and the sibling `fable_drawer2` are not here). API 28 of 28. Lint, tsc and build clean. Gate replay unchanged.
- Production build, throwaway database, stand-in model that logs requests: two codes told to June while Elias was out never reached a request for Elias. Nor did a fact, promise, nickname and place name settled from such a scene. June got all of them. A text to Elias while he was away reached only him.
- That run found one bug the tests had missed: after a private text, Elias kept texting from inside the room. Fixed in `replyMode`, now tested.
- A database without the new columns opens with every row kept and known to everyone.

## Real-model check, 24 December 2026

One scene through the real prompt, provider, settle and recall code, on a database in memory. Nora tells June a locker code while Elias is out and swears her to secrecy, texts Elias alone about a pub, and asks each about the other's secret. Then she tells Elias in the open.

| Model (LM Studio) | Result | Time |
|---|---|---|
| meta/muse-glimmer-1.5 (28B), short thinking | 14 of 14 | 121 s, 9 replies and 19 memory calls |
| qwen/qwen3-1.7b | 10 of 14 | 35 s |

- On both, no request for Elias held June's secret, and June's never held the private text. Every stored row had the right people on it.
- With the 28B, Elias honestly did not know, June kept her promise, each remembered their own secret by private text, and Elias's memory gained the locker only once he was told.
- The 1.7B's four misses are the model's own. Elias named the pub aloud in front of June, so it was rightly remembered as heard by both. It also saved nonsense ("june is letter") instead of the locker code.
- A first 28B run scored 11 of 12 and led to two fixes. Elias mentioned "that text about the Heron" beside June, because nothing told him it was private: such lines are now labelled `(by text, only between you two)`. Characters can still hint. June opened replies with "June:", copying how the others' lines are labelled, which is older than Phase 2: `dropOwnName` removes it.
- One run each after the fixes, so this shows it working, not how often a model is indiscreet.
- The 28B thinks at length before each reply. The test asked for `reasoning_effort: "low"`, which the app does not send. Left alone, the scene had not finished its first replies after two and a half minutes.

## Limits

- Privacy is per line. A secret inside narration that everyone present reads is not hidden from anyone in the scene. Send people away, or text.
- A character can still guess, and a small model may invent. This controls what they are told, not what they make up.
- Anything a character learned before this change stays learned.
- `fable_drawer2` (the Python reference) is not in this checkout, so its schema has no matching columns.

## Open for Ronan

- Should there be a way to whisper to one person in the room, or mark part of a line as private?
- Should old group chats get a review screen to say who was there?
