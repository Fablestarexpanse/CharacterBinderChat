NEXT: Steps 1 and 2 are done. Stop for review. Still wrong most often: homes nobody has (see Step 2). Then step 3, how they know.

# Group minds: the plan after Phase 2

25 December 2026. Replaces steps 3 to 10 of Codex's handoff (`FableChat_Cognition_Codex_Handoff.md`, 23 December; not in the repo). Phases 1 and 2 of that handoff are done: `cognition-phase-1.md`, `cognition-phase-2.md`.

## What was weak in the old plan

| Old step | Weakness | Now |
|---|---|---|
| 3. Attention: the average of six 0 to 100 scores | Nothing in the app produces those numbers. An average buries one strong reason under five neutral ones. It fixes a problem nobody has reported | Step 4, as a small offline comparison |
| 4. A separate store of beliefs | Since Phase 2, facts are already kept per audience, and two characters can hold different versions. Only how they know it is missing | Step 3, as a source on the facts we have |
| 5. Recall by association | No measurement says recall misses things. Meaning-based search needs an extra Ollama model many people will not have; without it recall matches words | Step 5, only if step 2 shows misses |
| 6. Quick reactions | Also decides who speaks, so it is the same work as step 3 | Joined into step 4 |
| 7. Goals | Promises are already stored, tracked and in the prompt | Dropped until something shows a gap |
| 8. Speak, act, wait or ignore | You send a line and expect an answer, so silence only makes sense for turns nobody asked for, and groups have none. Models already write actions | Step 4: may a second character chime in? |
| 9. Tidying memory | Duplicates, importance, scene cards and reflections exist | Step 5, same condition |
| 10. Guessing what others know | Placed last, as inference by a model. But who heard each thing is already recorded, so most of it is a lookup | **Step 1, done** |

Across the whole plan:

- It never checked the memory model itself. Everything rests on what that model writes down, and on small models that included "june is letter".
- Success was mostly "no leak", which says nothing about whether a scene got better. Each step now has a before and after on a real model, with more than one run.
- Ten steps, no reason to stop. Each step here can end in "not worth it".

## Steps

1. **Know who else knows.** Done, below.
2. **Check the memory model.** Done, below.
3. **How do they know?** Record on a fact whether it was seen, or told and by whom. Then a character can say "June told me", doubt it, and be corrected. Measure: asked how they know, do they name the right person?
4. **Who speaks.** Offline first: today's choice against a simple match to the character's card, on scenes written before looking at results. Turn-taking stays unless the match is clearly better. Then, opt-in, whether a second character may add a line, never more than one.
5. **Recall and tidying.** Only for misses step 2 or long chats show.

Rules for all of them: no extra model call per reply without a measured gain, direct chats unchanged, visibility before ranking, stop after each step.

## Step 1 · know who else knows

In the Phase 2 real-model test, Elias mentioned a private text in front of June. Asked directly, characters did not know who had heard what. June, told something alone, said "you just told both of us this morning".

Now a line someone in the group missed reaches the others as `Nora: (Elias was not there) …`. Remembered facts and scenes say `(Elias was not there)` or `(Elias knows too)`. The scene block explains the mark. A character's own lines are never marked, so they do not copy it. Direct chats, and lines and memories with no record of who heard them, are unchanged. No new columns and no model calls.

`tests/memory-eval/awareness.mjs`: June is told four things, alone or with Elias there, and is asked whether he knows. 64 answers a run, one run each.

| Model | | Before | After |
|---|---|---|---|
| Muse Glimmer 28B, short thinking | Told alone, from the talk | 5/16 | 16/16 |
| | Told alone, from memory | 13/16 | 16/16 |
| | Both there, from the talk | 12/16 | 16/16 |
| | Both there, from memory | 1/16 | 16/16 |
| | **All** | **31/64** | **64/64** |
| Qwen3 1.7B | **All** | **30/64** | **36/64**, too close to call |

Limits:

- It tests knowing, not discretion. A character can still choose to blurt something out.
- The wording was adjusted once after seeing the 28B's answers to these same questions, so 64/64 is a best case.
- A line whose speaker never named a secret is marked too: the mark says who was away, not what is private.
- If you tell June and Elias the same fact separately, the two rows become one and June's memory says "Elias knows too" though nobody told her.

## Step 2 · check the memory model

`tests/memory-eval/group-facts.mjs` runs the real extractor on two fixed group stories with known answers. The prompt was tuned on "letter"; "lamp" was written afterwards. Qwen3 4B in Ollama, five runs each:

| | Letter, before | Letter, after | Lamp, before | Lamp, after |
|---|---|---|---|---|
| Right things remembered | 38/55 | 53/55 | 16/25 | 22/25 |
| Promises closed too early | 34 | 0 | 16 | 0 |
| Wrong facts found by the check | 11 | 16 | 20 | 17 |
| Seconds a turn | 2.7 | 2.9 | 1.7 | 1.8 |

What was wrong: the model lists a promise as made and as kept in the same answer, and the app believed it. Almost every promise was forgotten within a turn or two. That also hid that real completions were not recognised, since everything was already closed.

What changed:

- The model is shown the promises still open (only those everyone present knows), after the conversation. Higher up it overlooked them.
- To close one it must quote the words that show it. The app checks the quote is in the new lines, is not the promise itself, and has not already closed another promise. Only a promise open before this turn can be closed. No quote, no change.
- The prompt asks for family ties (sister and brother were 2 of 15 before, 14 of 15 after) and for the thing itself as the object. "null" is no longer stored as a fact.

Tried and dropped: an example about an aunt named Rosa, which turned up as a fact in the story; a rule about what counts as a home, which changed nothing.

Limits:

- Wrong facts did not improve (31 before, 33 after, over ten runs). Two thirds are homes nobody has: "elias lives_at glasgow", when he said his brother moved there. Debts are also sometimes turned round.
- Small talk still leaves about two to five rows a time, partly earlier lines being read again.
- A kept promise is missed sometimes (3 of 5 in "lamp"). It stays open, which is the safer mistake.
- An edited memory prompt still gets the open promises and the request for a quote, because they are added after it.
- Not run on a larger model, or on a long story.
