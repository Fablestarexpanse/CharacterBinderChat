NEXT: 1 Jan 2027, all pushed to 3a47234 (spoken calls, voice notes, group scene playback); all pushed to 98217b7 (four small gaps, advisory fix); README and guide corrections pushed (6653009); `docs/wiki` published to the GitHub wiki on 1 Jan 2027 (wiki commit 296b9e5, links without `.md`). Pushed to d93e588. Then: time between texts (last entry) committed, not pushed until Ronan says. He allowed package-lock.json in that one commit; the standing rule (keep it out of commits) still holds otherwise. Voice is installed on this computer. plan-voice is done except your own voice notes by microphone (needs speech-to-text). `plan-missing-features.md` is finished (extensions not planned). Waiting on Ronan: the ordinary-play check of story recall ("run it"), or a new direction. Before that: 31 Dec 2026, engine step 1 (Ronan said yes): four faults reproduced and fixed (entry near the end); long test stories built and run (`tests/memory-eval/far-recall.mjs`, last entry: 28 of 52 reach the prompt). four faults fixed. Story recall trialled 31 Dec (last entry): passes its mark, 45 of 52 in the prompt, and is OFF (`RECALL.on` in `lib/chat/recall.ts`). Next (Ronan, 31 Dec: yes, but overnight, when he says he is going to bed): play `lantern` and `tavern` through `rp-soak.mjs --context 4096`, with and without `--recall 4`, twice each, Muse loaded with `--gpu 0.9`, a throwaway server on 3987. About 40 s a turn beside the memory model, so two hours or more. Started once and stopped at his word after 7 turns: nothing measured yet. Compare repeats, `echo`, lines in view, planted questions; then decide on turning it on. Plans for features other apps have and we do not (chat import, memory across chats, story package, chapters, model per character, journals, game master, themes) are in `plan-missing-features.md`, 1 Jan 2027: plans only, each waits for his yes. Ronan then said "start with the hardest": the game master, piece 1 (dice) is built, last entry; pieces 2 (world events that end) and 3 (narrator) are next and 2 needs the expiry trial first. Reports in `reports/`, blueprint `docs/engine-blueprint.html`. Before that: memory clutter is done (last section), 2026-12-26: health kept first, one topic one place, the prompt's example names refused; ten old lines stay. README screenshots wait until everything planned is in (Ronan). Other leads: about half the prompt places still go to things off the list; a promised future event (a wedding) can be closed early. The website is out of this project (Ronan, 2026-12-30): it will be rebuilt from the ground up later, so no work or notes for it here. The whole engine is drawn in `engine-map.html`. 1 Jan 2027: game master done as three options in Settings, Game (dice, world events, narrator; last entries); narrator commit not pushed until Ronan says. Then memory across chats by link (last entry), built and measured. Then chats and presets from other apps, with reading an imported chat into memory (last entry).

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
3. **How do they know?** Done, below.
4. **Who speaks.** Done, below. Offline first: today's choice against a simple match to the character's card, on scenes written before looking at results. Turn-taking stays unless the match is clearly better. Then, opt-in, whether a second character may add a line, never more than one.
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

## Step 3 · how do they know?

Characters remembered what they had heard but not from whom. A fact in a group now keeps, for each person who knows it, who told them (`facts.told_by`, for example `{"elias":"june","june":"player"}`), and the recalled line says `(June told you)`. It is per person because Nora can tell June and June can tell Elias, and both share one row. The first teller is kept.

The teller is worked out in code, with no model call: the speaker of the new line that holds most of the fact's words, the object counting double, the earlier line on a tie. If no line has any of the object, nobody is named. Nothing is said about facts you told yourself, facts about you, or facts about the teller. Direct chats are unchanged.

| Check | Before | After |
|---|---|---|
| `tests/memory-eval/who-told.mjs`: from memory alone, "who told you?", three possible tellers, Muse Glimmer 28B | 0/36, all "I don't remember" | 36/36 |
| Teller stored for the expected facts in `group-facts.mjs`, Qwen3 4B, three runs each | not stored | letter 17 of 17, lamp 11 of 11 |

Things remembered did not drop: letter 31/33, lamp 13/15. Also run in the built app with Qwen3 4B for both jobs: June, told alone, told Elias; asked who told him, he said "June. She told me", though that answer had the talk itself to go on.

Limits:

- The 36/36 is given the right teller. The second row checks that the right one gets stored, but counts only expected facts that had a teller, not those left without one.
- "Seen" is not recorded, only "told". Whether a character doubts a teller, or takes back what one said, was not tested.
- Facts only. Scenes and promises do not say who told whom.
- The reply right after a telling is written before that telling is saved, so it relies on the talk still being in the prompt.
- The 4B wrote the sale down badly in the app run ("marcus lives_at lighthouse"), and a summary called it a "collapse". The teller is only as useful as the fact it hangs on.

For step 4: "Elias is back. June, tell him what happened" was answered by Elias. `pickSpeaker` takes the first name in the line, but here the person spoken to is the second.

## Step 4 · who speaks

Set down before any result was seen:

- 72 scenes in six casts, written and labelled by an agent told nothing about how the app chooses (`tests/memory-eval/who-speaks-scenes.json`). The rules (`lib/chat/speaker.ts` and the candidates in `who-speaks.mjs`) were written without seeing the scenes.
- Clearly better means at least 5 more scenes right of the 18 in the kind a rule is for, and no more than 1 lost in any other kind. Otherwise turn-taking stays.
- The first run is the result. Anything changed after reading the misses is reported apart from it.

What was tried, in order. 54 of each set's scenes have a right answer. In the other 18 anyone may reply.

| | Named | Suits one card | Follow-up | All |
|---|---|---|---|---|
| **Set 1**, today: first name, then turns | 14/18 | 6/18 | 3/18 | 23/54 |
| First rules, unseen: name spoken to | 14/18 | 6/18 | 3/18 | 23/54 |
| Plus words shared with a card (1, or 2) | 14/18 | 7, 8 | 7, 3 | 28, 25 |
| Plus "you" stays with the last speaker | 13/18 | 6/18 | 6/18 | 25/54 |
| **Set 2**, today | 14/18 | 5/18 | 2/18 | 21/54 |
| Revised rules, unseen: name spoken to, then carry on | 15/18 | 5/18 | 8/18 | 28/54 |
| Card match alone (1 word) in place of carry on | 16/18 | 12/18 | 5/18 | 33/54 |

Nothing in the first run was clearly better. Its misses showed that surnames and titles were not read, and that taking turns sends nearly every follow-up question to the wrong person. The rules were revised on set 1 (39/54 there, which proves nothing) and frozen, and a second agent wrote set 2 unseen. On it, follow-ups gained 6 and nothing was lost, so it went in.

Now, with Auto: whoever the line is spoken to (called by name, any part of it, or turned to in narration, rather than the first name in it), else whoever it carries on with (a short line pointing back at what was just said goes to the last one who spoke aloud, unless it is said to the room), else the next in turn. No model call. Choosing who replies, texts and direct chats are unchanged.

After set 2, nicknames in quotes and lower-case titles were fixed ("hi teddy"), which makes it 16/18 and 29/54. That is after seeing the miss.

**Card match is not in.** It gained 1 or 2 on set 1 and 3 to 7 on set 2: not clearly better on both. It is the best lead for the scenes still missed ("my sourdough smells of nail varnish" should reach the baker).

**Second reply**, a switch beside the names, off by default and kept per chat. A line said to more than one person ("did either of you…", "Walt, Carmen, …") gets one more answer, never a third. Not when you chose who replies, pressed Stop, or it was a text. It costs one more reply. It fires on 11 of the 144 scenes, 2 of them labelled for one person though both name two.

In the built app with Qwen3 4B: "Is it tea or something stronger?" went to Elias, who had offered it; "Elias is soaked too. June, tell me…" to June; "Did either of you sleep…" to both.

Limits:

- The scenes were written and labelled by a model, one labeller each, with some debatable. Real chats may differ.
- 10 of 18 follow-ups in set 2 still go wrong: longer or wordless ones, and those going back past the last speaker.
- Rotation has less say, so one character can hold the floor through a run of short questions.
- Small models copy the first answer in the second one; see below.

### After step 4: two replies in a row

**Read aloud.** The second reply now waits until the first has been heard out. Stopping the first drops the second, a reply to a new line of yours still plays at once, and someone without a voice holds nobody up. Tested with a stand-in for the audio only: no voice server is installed here.

**Playing the other's part, or copying them.** `tests/memory-eval/own-part.mjs`, twelve casts, 48 lines a set, half of them answered by a second character as well:

| | Qwen3 4B, set a | Qwen3 4B, set b | Muse Glimmer 28B, set a |
|---|---|---|---|
| First reply flagged as playing the other, of 48 | 1 | 3 | 3 |
| Second reply copies 6 or more words, of 24 | 12 | 10 | 1 |

The flags overcount: all those read on the 28B only talk about the other person. So what Elias did in the app run is rare. Copying is common on the 4B and close to absent on the 28B.

Tried and dropped: a closing note to the second speaker ("Elias has answered. Now June answers too, … nothing Elias already said"). 12 to 5 on set a, which looked good, but 10 to 10 on set b. A larger model is the cure.

## Step 5 · recall

Set down before any result was seen (25 December 2026):

- Suspected from reading the code: facts are sorted by importance strictly before relevance, so with more than 20 known, a small thing you just brought up loses to any unrelated fact scored higher.
- Change: a quarter of the 20 places go to the facts that best match the last three lines, whatever their importance. Pinned facts, family, fears and vows keep their places. No model call.
- Check: `tests/memory-eval/recall.mjs`, 200 facts and 60 lines written by an agent told nothing about how recall works. The rules were frozen first (retrieval.ts 110c82148a71, overlap.ts 127cc3b3cbef).
- Worth it means at least 10 more of the 60 needed facts in the prompt, with 200 facts and mixed importance, and family, fears and vows kept as often as before. Otherwise it comes out.

Result, first run on the blind story. Needed facts that reached the prompt, of 60:

| Facts known | By words, before | By words, after | By meaning, before | By meaning, after |
|---|---|---|---|---|
| 40 | 44 | 50 | 45 | 53 |
| 100 | 26 | 35 | 27 | 45 |
| 200 | 15 | 25 | 18 | 33 |

That is with mixed importance. With every fact equally important the gain is 4 to 8. The bar was 10 at 200 by words, and it gained exactly 10, so it goes in. Family, fears and vows were kept as often as before (75% at 200 facts), except by meaning with equal importance at 200, 100% to 97%.

In the built app with Qwen3 4B and 200 facts, "Do you ever wonder what it said, June? The one you burned." got an answer that knew it was a letter and an apology. By the check, that fact did not reach the prompt before.

Limits:

- By words, nearly all of the gain is lines sharing a word with the fact (6 to 18 of 20). Lines that say it in other words did not improve (3 to 2), and the kept places can push such a fact out: June's being left at the altar was lost for one line that hinted at it.
- By meaning needs `nomic-embed-text`, in Ollama or loaded in LM Studio; see below.
- One story, written by a model, with importance handed out by a fixed pattern.

### By meaning, through LM Studio

- When Ollama has no `nomic-embed-text`, the app uses the same model in LM Studio, **only while it is already loaded there**. Measured: asking for it when it is not loaded makes LM Studio load it and unload the chat model it had loaded on demand, so every reply would wait for a reload. Loaded by hand it stays beside the chat model.
- Memories written before the model was there get their vectors in the background after a reply. Until then they are matched by words. Before, they scored nothing as soon as the line itself had a vector.
- In the built app with 200 facts and none embedded at first: 34 of 60 needed facts with the model loaded, 26 without.
- Having vectors also turns on folding of repeated facts, which was already there for Ollama. None of the story's 200 different facts would be folded. Near-twins that differ only in a number or a date are ("owes Marcus 20 pounds", then "200 pounds"), and the newer one wins.
- Still missed: "two-for-one on crab rolls, my treat?" did not bring back June's shellfish allergy.

### Tidying

`tests/memory-eval/everyday.mjs`: ordinary chats of 45 turns, most of it tea and weather, with 15 lasting facts in each, written blind. The real extractor with Qwen3 4B, then the real recall. After 45 turns there were 100 to 176 facts, about half of them neither lasting nor asked for, and 10 to 13 of the 15 lasting facts were written more than once.

What was wrong:

- **Made-up family.** The cat was somebody's father, a mother was also a sister. Family is always kept in the prompt.
- **Parts of words.** "kin" for family matched "loo-kin-g", "rank" matched "d-rank". Such facts were always kept. With this model's wording it was one row, in the 200-fact story it cost a quarter of family, fears and vows (75% kept, now 100%).
- **Repeats in the kept places.** Three notes about one crypt left no room for a daughter.
- **Belongings.** "has a scarf" scored as high as a job.

What changed, none of it with a model call:

- A family fact is only written if that relation (or its other side) was said in the new lines. Stories not in English are left alone.
- Hints match whole words.
- One kept place for each fear, relative or promise, promises last, since up to five open ones are in the prompt anyway. Bare "has", "has_object" and "will_…" facts count as minor.

The bar, set beforehand: 2 more of 15 in the prompt per story, wrong family halved, at most 1 lasting fact fewer written. "ferry" and "keep" were used to work it out. "ship" was written after that, with the rules frozen, and run twice with each version:

| ship, unseen | Before | After |
|---|---|---|
| Wrong family facts stored | 14, 17 | 2, 0 |
| Lasting facts in the prompt, mean over turns 8 to 45 | 10.4, 7.0 | 9.1, 10.3 |
| Lasting facts written down | 15, 15 | 12, 15 |

- The family check passes. All its refusals in 32 repeated turns were wrong, or a true tie already written.
- The recall part misses the bar. On the same memories it gave -0.4, +1.7, +1.0 and +2.0 (it was +1.7 on both of the other stories). Kept because it costs nothing and true family lines in the prompt rose in all four, but it is a commit of its own and can be reverted alone.
- The three facts not written in one run (an allergy, marzipan, a promise) are nothing the check looks at. The model varies that much from run to run.

Tried and dropped: hiding a second relation to the same person when recalling. It changed nothing.

In the built app, asked about family from the ship memories, the captain named the daughter and the late husband, the wedding and the watch. He said he had promised the husband to be home for it. It was the daughter.

### Promises, and facts written twice

The prompt shows five open promises. They were listed newest first, all of the character's and then yours, so a character with five of their own never saw one of yours.

- Both sides take turns now, and a promise the last lines are about (two words in common) comes first. `tests/memory-eval/promises.mjs`, on the eight stored everyday chats: when a lasting promise or debt was being talked about it was among the five 44 of 72 times, now 68. Taking turns alone gave 44. These chats had been seen, and the rule was chosen on them.
- Leaving out promises that look alike was tried and dropped: no gain, two times worse.
- Qwen3 4B, asked six times who photographs the wedding and at what price: "no charge" 6 of 6, clearly said 1 of 6 before. Who promised is still muddled, because the promise is stored under both people.
- A character writing first "because of the promise they made" could name one of yours. Only theirs count now.
- An existing chat gets the new order the next time its memory is written.

A fact is refused when it only differs in spelling ("cardamom_buns", "a kettle") or in the verb for a fear, a belonging or a promise ("has_fear", "fears"). Writing the 1,019 facts of those chats again refuses 43, all true repeats when read. It tidies the memory list and does not change recall.

## Who made the promise

The memory model filed Nora's promise under June too, so June claimed it. `promisorOf` (`lib/server/promisor.ts`) compares the description with the lines: when one person's own "I'll / I promised / I owe" clause says it, and nobody else says it back in the same words, that person made it. Otherwise the model's answer stands. A corrected copy then meets the ordinary repeat check, so a promise written under both is kept once.

- Eight stored 45-turn chats, 100 promises: 9 change hands, all 9 from the character to the player, all right by reading. The rule was written after seeing these rows.
- Three fresh runs of the same stories: one wrong owner left, a description ending "with a deadline implied by the conversation". Those added words are now ignored.
- Two blind sets of 24 short scenes (`who-promised.json`, `who-promised-2.json`; 26 and 35 promises): **almost no change**, one wrong owner fixed over five runs. On scenes of 2 to 5 turns the model rarely picks the wrong person (2 to 4 a run), and most of those promises are worded without "I'll", which this does not read. The gain is in long chats, where lines are read again and again.
- Tried and dropped: for a promise under two people, giving it to the only one who "gave their word" near it. It fixed nothing on the second set and once gave the character's promise to the player.
- Promises already stored are not touched. One model measured (4B).

## Promises written twice, as promises and as facts

Part of the clutter is one thing stored in two tables: "has_promise teach_player_to_dock" beside the open promise. The copies held 1 to 5 of the 20 fact places, some said only "has_promise Joss", and some had the wrong owner, undoing the section above. Recall now leaves out a promise fact that restates an open promise or names only a person, and the prompt shows seven open promises instead of five. Nothing is deleted, so it works on existing chats.

- Lasting facts in the prompt, every turn from 8 to 45 against the memories after 15, 30 and 45: eleven stored chats 73.9% to 75.5% (one down two points, ten level or up). Two new stories written blind (`everyday-2.json`: night-bakery, winter-hut), two runs each: 74.9% to 76.0%, none down.
- A copy of a promise marked kept or broken stays in: models close promises too easily, and then the fact is all that is left.
- `everyday-2.json` has now been seen.

## Promises closed that nobody kept

A closed promise leaves the prompt, so the character forgets it. The quote rule was not enough: over five 45-turn stories the memory model closed 21 promises and, read by hand, about 18 were wrong. "I'll drive you to the airport" was closed by "Does the van need petrol?", the radio by "in pieces on my kitchen table".

The same model answers one narrow question well. Each claim that passes the quote rule is asked again on its own ("has Marcus now actually done it? kept, broken or open"), and so is any open promise the new lines share two topic words with. No clear answer leaves it open.

- Five stories again from scratch: 6 closed, all 6 right by reading.
- 48 short cases written blind (`promise-kept.json`: 16 kept, 8 broken, 24 open), through the extractor: none of the 24 open ones closed. 5 of 16 kept and 5 to 7 of 8 broken were noticed. The rest stay open, the smaller mistake.
- Wording picked on half the cases. On the other half, asked directly three times each: open 36 of 36, kept 18 of 24, broken 9 of 12.
- Asking for a reason before the answer made it worse (wrong closings on the development cases 15 of 62 against 2 of 62). Asking whenever one word is shared, or about every open promise, brought wrong closings back.
- Cost: about 0.3 s a question on the memory model, usually none or one a reply, five at most.
- In the running app, with the 4B model: petrol left the airport promise open, arriving closed it.
- Promises closed wrongly before this stay closed in existing chats. One model measured (4B).

## One promise listed twice

- **Copied onto the other person.** A few turns on, the model writes an open promise under the other person too ("Will not light a fire near Kestrel" as Kestrel's own). Now refused while the first is open, unless the lines show this person saying it. Replaying the recorded model answers of ten 45-turn runs: 90 promises written before, 85 now. By reading, the refused ones were copies. A second person who only agrees ("me too") in a later turn is not written down.
- **Reworded by the same person: tried and dropped.** Measured on 80 blind pairs of notes, 40 the same promise and 40 different ones that sound alike. The existing check (half the words shared) catches 0 of the 40 rewordings and refuses 0 of the 40 different ones. Counting a fragment of a longer note as a repeat caught 3 and refused 14 different ones. The 4B model, asked directly, caught all 40 but called 18 different ones the same. Two entries for one promise cost less than losing a real one, so nothing changed.

## Clutter: old lines read over again

Of 1,602 facts the 4B model reported in six recorded runs (ferry, keep, ship), 269 had a word of their object in that turn's lines. The rest came from the 14 older lines sent as context, and were often pinned on the wrong person or place: June "lives at" six places, and 323 stored facts were overturned.

Now a fact whose object was not said in the new lines may add something, but may not overturn where somebody lives, is or works, and may not add a possession of importance 0.6 or less (`isIdleReread` in the extractor).

| Recorded runs, replayed | Stored | Not on the list of real facts | Overturned | Real facts written | Changes known | Real facts in the prompt |
|---|---|---|---|---|---|---|
| ferry, keep, ship: before | 579 | 341 | 323 | 82 of 90 | 3 of 12 | 74.9% |
| after | 516 | 276 | 110 | 82 of 90 | 8 of 12 | 73.5% |
| night-bakery, winter-hut (not read while choosing): before | 602 | 405 | 192 | 55 of 60 | none in them | 74.9% |
| after | 513 | 326 | 59 | 56 of 60 | none in them | 75.0% |

- "Not on the list" overstates clutter: the lists hold only what each story was written to test.
- The drop in the first prompt figure is mostly wrong lines that had counted ("Tamsin lives at Skerry Bay" for Okoro's house).
- **Tried and dropped.** Refusing everything not said now: 15 of 82 real facts lost, because the second reading catches what the first missed. Protecting "is ..." facts the same way: one slot holds many different things, so June's father fell out. Refusing repeats of a stored fact: one to four lost. Refusing small possessions even when said: a deadly mushroom allergy was stored as "has ..." and lost.
- A move told without naming the place ("I live there now") is not picked up until the place is named.
- Existing chats keep what they have.
- One fresh run with the live model, winter-hut, 45 turns: 102 facts stored, 48 not on the list, all 15 real facts written and 12 in the prompt. Two earlier runs, made before this rule and other small changes: 162 and 146 stored, 99 and 90 not on the list, 15 written, 9 in the prompt. One run, so a sign rather than a measurement.

## Kept promises nobody named

A story shows a promise kept without saying so: the key turns and the waltz plays. The app only asked about a promise when the memory model claimed it or the new lines shared two of its words, so many were never asked about. Asked directly, the 4B model was right on 13 of the 16 kept cases in the first set.

Now the other open promises (12 newest at most) are each asked "is that still left to do?" (`memory.promise-done`). A "done" only puts the promise forward; `memory.promise-check` must then say "kept" too.

| | Before | Now |
|---|---|---|
| Kept promises noticed, first set (16) | 5 | 11 |
| Kept promises noticed, second set (20) | 13 | 14 |
| Open promises closed wrongly, both sets (56) | 1 | 1 |
| Closed over ten recorded 45-turn runs, live checks | 8 | 13 |

- **The gain is where the scene does not mention the thing.** The second set (`promise-kept-2.json`, written blind) names it more often: the old code already asked about 18 of its 20.
- Of the 5 extra closings in the long runs, 4 are right by reading. The wrong one closed "attend her wedding" before the wedding.
- "Before" for the long runs is the promises closed without the new question's help, not a separate run of the old code.
- **Not a clean holdout.** The wording was chosen on the first set and three stories. The second set was then used once to reject the first design, and the rule that both must agree was chosen after reading the long runs. All of it is now seen.
- **Tried and dropped.** The new question instead of the old one: 10 of 20 on the second set against 13. Either question alone being enough: 13 of 20, and it closed two promises wrongly in the long runs. The old question for every open promise: "I've moved out!" closed "photograph the wedding".
- Cost: under 0.1 s a question on a graphics card, about 1.2 s on the processor alone, after the reply. With 12 open promises that is 15 s of background work on such a computer.

## Promises put right by hand

Ronan's go, 2026-12-26: a promise closed too early could not be brought back. Memory → **Promises** lists every promise the character knows of. An open one can be marked Kept, Broken or Drop (stored as "forgotten": never really a promise); a settled one can be reopened.

- The change reaches every character in the chat who knows of the promise, at once. A turn being read at that moment is still saved.
- Regenerating the reply that closed a promise leaves your mark alone.
- In a group, a promise settled while somebody was away has a second copy that is still open for them. Each copy is marked on its own.
- A reopened promise can be closed again by a later reply that seems to show it done. There is no lock.
- Tried in the built app on a copy of the test chat: reopen, kept and drop, both characters' lists, 375 px wide. Not tried with a live reply.

## Loose ends found while drawing the engine map (26 December 2026)

Found by checking who writes and who reads each piece of memory. All five are fixed; the four that change what a character is told were reproduced as failing tests first (`tests/unit/liveCore.test.mjs`).

- **A group member could miss a new promise.** The open list and the feelings were copied into core memory only for the character who spoke. They are now worked out when the document is read (`liveCore`), so no reader can be late. The stored copy is kept for everyone present, for the snapshot a branch starts from.
- **Fading arrived a turn late.** Same cause, same fix.
- **Scenes could push out insights.** Five cards were picked, then split into 3 scenes and 2 insights. They are now ranked together and counted apart.
- **Feelings between characters were not read by any reply.** Now `[Feelings toward Others]`, their own feelings only, up to 5 people, leaving out anything near neutral. On the memory model, June asked four yes-or-no questions about trusting Elias, 24 answers each: "yes" 18 with no feelings told, 9 with trust low, 19 with trust high (`tests/memory-eval/feelings.mjs`, small set). Told all the time it became clutter: June raised Elias unasked in 6 of 18 replies with trust low and 15 of 18 with trust high, 0 with nothing told. So a feeling is told only when that person is in the room or named in the last lines (`feelingsToShow`): 0 of 18 since. With him in the room he is mentioned as often as without it (17 none, 14 low, 17 high). Worth remembering for the clutter work: whatever is put in the prompt gets talked about.
- **`recent_emotional_events` was never written.** Removed rather than filled: mood, the hurt note and scenes already say it, and one more thing for the memory model to write is more clutter. Old documents may still hold the empty list; nothing reads it.

## Clutter: which facts get the 20 places

On eight recorded chats (all seen), 68.6% of the lasting facts reached the prompt, turns 8 to 45, and half of the 20 places held something not on the list. About 8% were never written down; the rest were written and lost their place. What lost: health (a cashew allergy in 0 of 15 turns, going blind, dementia). What won: one topic in several wordings (cardamom buns three times).

- **Changed.** Health is kept like family, and first. One topic gets one place until every place has been offered round; facts with different numbers are different topics. 68.6% to 73.5%.
- **Tried and dropped, no gain:** deaths kept like family, clothes and food counted as minor, named animals not counted as belongings, more or fewer kept places, more places for what was just said.
- **Result: 65.9% to 70.1%, so it stays.** Two new stories, two runs each: allotment 57.6 to 60.1 and 60.9 to 61.2, caravan-road 79.9 to 80.2 and 65.0 to 78.6. Nearly all of the gain is that last run. The writer was told nothing about ranking, but had the project's rules in its context, so call the stories unseen rather than blind. They have now been seen.
- **Bar for those stories, set before they were run:** at least 3 points more of the lasting facts in the prompt over both, and neither story down by more than 3. Frozen at retrieval.ts 8039875478f8, predicates.ts 60ed79f20b6d.
- **Fewer old lines: no.** The memory model sees 10 lines it has read already. With 4, over three stories, 68.7% of the lasting facts reached the prompt against 79.4%, and 53.1% of places went to other things against 45.5%. With 2, the one story finished was worse too (71.6 against 79.2). Stopped after three stories, since it was worse on both counts. Ten stays.
- **Our own examples were becoming memories.** A live group chat put June in a "lower city safehouse", the example in the extraction prompt. It had got into 5 of 18 recorded chats, 17 times in one, each able to replace a real home. "Kaelen" and "kaspar_division" leaked the same way.
- **Taking the examples out was worse.** Same code, the lamp story, six runs each: with them 24 of 30 remembered and 3 wrong facts; with placeholders instead 23 and 17; with a plain rule 23 and 14. So the prompt is unchanged and code refuses them: `EXAMPLE_NAMES` in `memoryExtractor.ts`, unless the story uses the name itself. A home or workplace with less than half its words in the lines the model was shown is refused too: 5 of 159 on file, four from the examples and one compost heap in a "garden".
- **After it, letter story, four runs:** 39 of 44 remembered, no promise closed early (31 of 33 and 53 of 55 in earlier sessions). The misses were a brother, a promise and one home; read as run-to-run variation, not proved.

## Kept promises still missed: nothing changed

Looked at because about 11 of 36 kept promises in the two older scene sets go unnoticed. **On 60 new scenes** (`promise-kept-3.json`, written by a helper that never opened this repo) **the code as it stands noticed 23 of 24 kept and 8 of 10 broken promises, and closed none of 26 open ones.** One run. The older sets are simply harder: most of their misses need a leap ("dark as midnight, flecked with points of light" is the star-sword).

Tried, and taken out again:

- **A third question where the first two disagree** ("it has not happened yet" or "it has happened", with and without the lines before). Asked directly it rescued 4 of 8 with none of 18 wrong. Through the real extractor, only 26 of 36 against 25, and on the new scenes 22 of 24 against 23. The bar set beforehand was 2 more.
- **Listing what just got finished, without naming a promise, then matching.** 9 of 56 open promises closed wrongly.
- **Asking only "has it happened?"** 15 of 56 open ones closed wrongly.
- Swapped answers, copying the words that prove it, and "is it behind them?" were all worse.

**How safe the present rule is in long chats:** promises from the seven 45-turn stories against every later turn, 555 checks. The two questions together closed 5, all kept by then, by reading. "Is it kept?" alone would have closed about 15 too early, so do not drop the other one.

The limit is the 4B model's judgement, not the wording. A better memory model would be the next thing to try; all three scene sets have now been seen.

## A paper on this memory system (read 31 December 2026)

`Improving_FableChat_Memory.md`, handed in by Ronan. It measured commit `6f3fe60`, before batch 2 of the audit. The three findings are fixed, the larger ideas are not started.

- **Your line lost to a reply opening (prefill):** real, fixed as M9 the same day. Still open: with a very small window, optional scenes are not dropped to make room.
- **The newest question missing from the search:** fixed. `searchText` gives the newest line its room first and keeps both ends of a long one (10 of 11 in the paper, against 8 for the last 600 characters). Something said only in the middle of a very long line is still missed. Cutting by code unit could also split an emoji, which failed the request and left that reply without memory; it cuts whole characters now.
- **An old promise you name cannot be found:** fixed. `liveCore` cut the list to 20 before `promisesToShow` ranked it. All are ranked now: 18 to 30 of 30 here too (28 open, 3 topics, both sides, 5 ages). Two words must still match, so a promise asked about in other words is still missed.
- **Worth a trial, larger:** searching the original line as well as the fact; a "keep confidential" mark; hurt described by what caused it; the inspector saying where a memory fell out.
- **Not worth it now, the paper agrees:** more graph, a search service, more agents.

## Characters who see things their own way (handed in by Ronan, 31 December 2026; nothing started)

Five papers, read here as abstracts (and DualMem's project page) only. What each one says, against what FableChat has:

- **DualMem** (arxiv 2612.06745): a plain fact and, linked to it, what this character makes of it. The gain comes from a 4B model *trained* for it: the same abstract says untrained models, even at 685B, "rarely retain" the interpretations. So our untrained 4B memory model may well not manage it, and that is the first thing to measure. Their dataset is CC BY-NC.
- **Nemori** (2508.03341): keeps what could not be predicted from what is already known. It is about which facts deserve keeping, tested on ordinary assistants' memory. A character changing their mind because you surprised them is our extension, not their result.
- **PersMem** (2609.34372): personality sets what is felt, kept and recalled. Modest: 67.5% on telling personalities apart, 6.7 points over picking memories at random.
- **Inner Thoughts** (2501.00383): private thoughts, and choosing when to voice them; people preferred it. Who answers and reaching out here are rules on purpose, because a model asked whether to speak was not trusted.
- **ReverieMem** (2606.25632): first-person memories, who may know what, and manner by situation. The "who may know" part is what `known_to` and `told_by` already do. Manner by situation is new here.

Suggested order: (1) interpretations, as a trial outside the app: the same scenes given to three different characters, does the 4B model give each a view that fits them, that the scene supports, and that is not said of the others? Go on only if it does. (2) Views that can be revised, with the event that changed them, replaced and undone the way facts are. (3) Recall weighted by personality, then manner by situation. Private thoughts last. Rule for all of them: a view is stored as a view, never as a fact, or a character's wrong idea becomes the truth of the story.

## Roleplay on a real local model: Muse Glimmer 1.5 30B Uncensored in LM Studio (31 December 2026, Ronan away)

NEXT: three rounds done. Open: feelings where trust and fondness pull apart (one verdict moves both), the size of a feeling, a story's first price forgotten in a 4,096 window, nothing on private views (tried on the chat's own model, no gain: last entry here).

- **Muse thinks before every line: 560 to 840 tokens and 37 to 51 s for a two-sentence reply (18 tokens a second), and with 600 max tokens no reply at all.** LM Studio ignores `reasoning_effort`, `reasoning` and `chat_template_kwargs` for it. Its template (read from the GGUF) looks for `Reasoning strength: N` in the system text, else writes 512. With 0, 1 or 8 there: 12 to 16 thinking tokens, 6 to 8 s. With 32: 23 s. On the real, longer prompt 0 is erratic (9 to 628 tokens; it was not trained on it) and 8, its own "low", is steady (7 to 88), so 8 is used. Starting the reply for it (a trailing assistant turn) also skips thinking, but a blank start sometimes gives an empty reply.
- The memory model beside it does not slow it: 18 tokens a second with and without.
- **Thinking off (now the default; "Think before replying" in the chat's settings and presets): 41 to 84 s a reply became 6 to 16 s**, story `lantern`, 34 lines, Muse in character throughout, 6 of 6 planted facts known.
- **The first word slowed from 2.4 s to 9 s as the chat grew**: memory sits in the system prompt, in front of the history, and changes every turn, so LM Studio re-reads all of it. Same prompt with memory after the history: 7.5 s became 2.7 s (6,300 tokens).
- **Once the window is full the history slides by one line a turn**, which throws the cache away again (13 to 19 s to the first word). Drop old lines in steps instead.
- **The app assumed 8,192 for every LM Studio model.** `/api/v0/models` says what the model was loaded with.
- **Muse loops.** In one run "You talk too much when you're nervous. I can hear it in your coat" was in nearly every reply from turn 18 on. Four turns of that loop, eight replies each, five-word phrases already used: memory last 19%, memory first 12%, repeat penalty 1.1 18%, frequency penalty 0.4 19%, repeated sentences cut from the history 7%, **the worn-out lines named in the notes 2%** (`wornOut`).
- **What made it loop was us.** `[Shared Language]` asks the model to use the pair's running jokes, and the extractor put the character's own passing lines there ("You talk too much when you're nervous. I can hear it in your coat", "Keep it warm. Don't try to be clever and walk it off in the rain"). Said again because they were listed, they were counted as reinforced. In the group story Oskar reused 15 to 26% of his phrases that way. An entry now needs you to have said it too.
- **A 4,096 window kept one line of the chat**, from turn 24 on: 2,048 tokens held free for a reply of about 200, and memory took the rest, so the character could not see their own last sentence. Memory alone still knew 5 of 6 facts. Now the reply holds a quarter of the window at most (half when thinking), and the conversation gets half of what is left: scenes and insights go first, then jokes and all but ten facts.
- **Corin's lost sister was written down as Maren's.** A relative now belongs to whoever said "my sister" (`kinBelongsTo`), when exactly one person did.
  Measured again at 4,096: 14 to 21 lines kept from turn 24 on, 5 of 6 known, 12.8 s a reply. The miss is the price agreed in the first lines, in neither the kept lines nor the ten facts.
- **Full window, second run (`new2`)**: 13.2 s a reply, first word 5.1 s, repeated 0.03, 5 of 6 known. The miss is the check's: asked for the compass, she said it lay on the chart table, without the word.
- **The new "is it a promise?" question also refused real promises**: 3 of 49 and 2 of 51 in the two `who-promised` sets. When the lines have that person saying "I'll ...", an "order", "remark" or unconditional "threat" answer no longer refuses it. After: 2 of 48, one of them worded "You'll have the rest by Sunday". Runs differ by that much, and the rule was written after seeing these scenes, so this is a repair, not a measured gain. `promise-kept` after the change to asking: first set 10 of 16 kept, 4 of 8 broken, 0 of 24 open closed; third set 23 of 24, 8 of 10, 0 of 26. `group-facts`: letter 30/33, lamp 12/15.
- **"Maren has_name Corin"**: a name that belongs to another person in the story is refused.
- **Trust was close to a coin toss.** The same story with the same lines from you ended with Maren's trust at -56, -35, -9, 4, 23, 34 and 52, and affection never moved. The extraction prompt decides feelings as a side job. On labelled scenes it noticed 5 of 21 trust changes and 0 of 22 in affection.
  Now `memory.feeling` asks one thing alone: was what you did kind, a wrong, or ordinary? Code moves trust and affection by 6 (losses still count 1.5 times), or by the extraction's own number when that goes the same way and is bigger. Set 1 (24 scenes, mine) chose the wording out of seven; set 2 (36, written blind) was then run once: trust 13 of 21, affection 16 of 22, invented 0 and 1, wrong way 3 and 1. The bar set beforehand was at most 2 wrong ways, so trust missed it by one; two of the three are scenes built so trust and fondness pull apart. Through the real extractor (`feelings-move.mjs`): 8 of 13 and 7 of 11 on set 1, 16 of 21 and 19 of 22 on set 2, which had been seen by then.
  Five recorded plays of the lantern story read again: trust 24, 51, 34, 33 and 39 (the commit message says 24 to 39; the 51 came in after it). Still a spread, but always the same direction. About 0.3 s a turn. Group story after it (`tav3`): 3 of 3 known, repeated 0.03, nothing failed.
  Dropped: asking for trust and fondness directly (says "more" to small talk and to betrayal), naming the deed from a list, a confirming second question (no gain), and asking how much it matters (everything became "much" and small talk became kind).
- **The self-image fed on itself.** Rewritten by the 4B after every reply from its own last version: 4,543 letters after 34 turns, 21 rewrites, a boat mechanic turned mystic of "wind" and "silence", and handed to the chat model as who she is. Now the model says only what happened in the new lines and code adds it; the older part is shortened past 1,800 letters; the self-image is asked about every eighth exchange and moves only at a turning point. `inner-state.mjs` on two saved stories: planted facts kept 7 of 9 became 8 and 9; words nobody said 71 became 28 and 26; 5.0 s a turn became 0.9.
- **Offhand lines became promises** ("Forty crowns buys passage, not lessons", "Keep hands on the lines", "I'll tie you to the mast") and came back in every prompt. Each new one is now asked about alone (`memory.promise-real`, `is-a-promise.mjs`): first set 11 of 12 promises kept and 9 of 11 others refused, a set written afterwards 12 of 12 and 11 of 11.
- **Tokens were counted as English.** Russian was 1.7 times longer than guessed, Japanese and Korean 3 to 3.5 times: a full window overflowed and the server cut the start off.
- **Interpretations trial, 4B memory model: no.** `views.mjs`: 24 views (two casts of three, four scenes), read blind by Muse. Whose view it is was seen in 17 of 24 (a guess gets 8), often because the view parrots the card ("a gambler who..."), but only 10 of 24 rested on what happened, and most said the same thing ("Wren is hiding something"). Not built on this model.
  Written by Muse instead (`MODEL=lmstudio`): 19 of 24 recognised, and plainly better to read ("Dorian thinks Wren is playing a hand, to see if anyone will count the worry twice"). Muse judged only 9 of its own 24 "borne out", so that second question is too strict to tell good from bad: do not lean on it. The idea waits for a better background model, or for permission to use the chat's own model for it now and then (about 10 s a view).
- **Group story `tavern`** (three people, a secret whispered to one): never told, nobody written for by somebody else, 3 of 3 known, before and after. Oskar's reuse of his own phrases: 15 to 26% before the shared-language fix, 0 to 7% after.
- **Private views written by the chat's own model: not built.** `views-used.mjs`: 6 characters, 2 stories of three events (the last turns the first two over), 24 replies from Muse with and without the character's own view of the user, everything else the same. A blind reader already knew the speaker without the view 23 times of 24 (24 with): the card does that work. Muse as judge preferred the reply with the view 13 times, without 8, split 3: could be chance. **10 of 12 finished views state something that never happened** (a surgeon decides you are dying of a fever, and still believes in it two events later), because each is written on top of the last; replies that invent: 14 without, 15 with. An idea a character is wrong about would be fine; one that contradicts the story and is told to the model every turn is not. Cost would have been 5 to 10 s a view. What a model writes from its own last version drifts, the same as the self-image did.
  Two runs were thrown away: Muse still thinks 120 to 180 tokens on a short prompt (7 to 88 on a chat-sized one), so a limit of 160 gave empty views and two identical prompts, now an error; and Qwen 35B as pairwise judge took whichever answer came first, 24 of 24. Check both before believing a comparison.
- **LM Studio may put most of a model in ordinary memory.** Loaded by a request just after another big model, Muse had about 4.6 GB on a 24 GB card and wrote 3 tokens a second; loaded with `lms load ... --gpu max --parallel 1`, 45 to 50 (18 in the runs above, on LM Studio's own choice). **Not usable in the app: that leaves 0.3 GB of the card free, and as soon as the memory model writes beside it Muse falls to 4 tokens a second.** `--gpu 0.9` leaves 1.3 GB: a 150-token reply to 1,500 tokens took 8.5 s alone and 18 s beside the memory model (0.8: 15 and 16 s). The README said "all the way up" for an hour; corrected.
- **Texts, calls, replies written again and second replies, played for the first time** (`nightline`, twice, and `table`; Muse). 6 of 6 facts known both times, nothing cut off or failed, a rewritten reply shared at most 6% of its phrases with the one thrown away, no text or call was written as a scene once the first fault below was fixed, and a second reply came for the five lines said to more than one person and for no other. Found and fixed:
  - They picked up the phone and answered by text, if a text was the last thing you had sent: `replyChannel` skipped the call's own start.
  - The family check asked whether the new lines were English, and a five-word text is not enough to tell, so an aunt went in as a sister and stayed in every prompt. The whole window decides now.
  - `lives_at` was written for a bench, a clock and the town a train was going to. Unless somebody spoke of living it is `located_at`. Four everyday stories: 51 of 60 lasting facts written, 42 in the prompt.
  - **A whispered secret was said aloud.** History marked the line as private, but nothing said the others were listening now. One line does (`whispered.mjs`, 3 secrets, 3 questions each, 4 samples of both, taken in turn): 11 of 36 without, 2 of 36 with, and one of the 2 is "my arms are fine". Written after seeing the first secret; the other two were not changed after.
  - Not fixed: `works_at` takes any place.
- **"He's in hospital" was filed under whoever said it.** `whose-fact.mjs`, the real extractor: a fact about somebody absent was given to one of the two people talking in 4 of 12 scenes of mine and 8 of 40 (20 written blind, run twice). Mostly places and jobs, and usually beside the right fact, not instead of it. The sentence says whom it is about, so code reads it (`saidOfAnother`): refused only when every sentence with the fact in it speaks of a he or she, and none says I, or you to the subject, or names them. After: 0 of 12, 2 of 40; both left are belongings ("player has a stone house"), which the rule does not judge. Facts about the two talking kept: 21 of 32 before, 27 after, which is the model's own swing. In the first 15 turns or more of four everyday chats it refused two facts, both rightly ("Wren is a dog"). A refused fact is not given to the right person: guessing "he" would make up what is now only missing.
- **Four faults reproduced, then fixed** (31 Dec 2026, `tests/unit/blueprintFaults.test.mjs`; the stub memory model. Fixes under the list). Found by reading the code for `engine-blueprint.html`, then run:
  - **Clear chat keeps the memory.** 25 turns, then the messages replaced as the button does: trust 64 and 4 scene cards unchanged, so the first reply of the "new" story is written with all of the old memory. The next saved turn takes back the newest 20 turns only (the undo journal): trust 21.7 where a fresh chat gives 4, and 5 old receipts with their facts stay for good.
  - **Lines marked read that were never read.** 16 unread lines in one turn: the extraction prompt holds lines 4 to 15 (`extractionPrompt.ts`, last 12), the receipt lists all 16. Happens after turns that failed or were skipped by the gate.
  - **A failed 8th turn loses its scene card for eight exchanges.** Turn 8 failed, turns 9 to 15 saved: no card. The card at 16 covers its last 16 lines, so the scene is late, not lost, unless 16 fails too.
  - **"Is tired" replaces "is a doctor".** `is`, `status`, `works_at` and the location family hold one value each. `wears a red coat` and `wears a blue dress` both stay live: nothing ends a passing state outside those four.
  Fixed the same day (Ronan: "Fix bugs"): Clear chat now also purges the chat's memory, in the settlement queue (real run on the 4B: 8 exchanges, 21 facts, 5 cards, 8 receipts, all 0 after the button's own function); the extraction prompt reaches back to the first unread line; a card or reflection is due when a turn reaches or passes its multiple; `is` no longer holds one value. Left alone on purpose: nothing ends a passing state ("is tired", "wears a red coat" stay live). That is the expiry idea in `reports/Outside ideas for roleplay engines.md`, a trial, not a fix. Far recall not rerun after the fixes: the stories had no failed turns and no clear, so only the `is` change can move it.
  Not run, design questions for Ronan: feelings fade by the real clock; a silent witness in a group gets no story-so-far sentence.
- **Far recall: the yardstick for everything after this** (31 Dec 2026, `far-recall.mjs`, stories in `far-recall/`). Four stories of 60 exchanges written blind by other agents (harbour, winter, letters, slowburn), both sides scripted, so the script stands in for the chat model and only memory costs time (about 11 minutes a story on the 4B). Every answer is said once in the first 35 exchanges; the window is 4,096, so 15 to 23 of 121 lines are in view and none of the 52 answers is. Then 15 questions a story, put to two chat models from the same memory and thrown away again.
  | of 52 out of view | stored anywhere | in the prompt | answered, Muse 30B | answered, Qwen3 1.7B |
  |---|---|---|---|---|
  | all | 41 | 28 | 24 | 18 |
  | detail (17) | 15 | 12 | 9 | 7 |
  | changed (11) | 9 | 6 | 4 | 1 |
  | exact wording (10) | 5 | 2 | 3 | 3 |
  | promise (6) | 6 | 6 | 6 | 5 |
  | where or what at a past moment (4) | 2 | 0 | 0 | 0 |
  | limit or stop word (4) | 4 | 2 | 2 | 2 |
  In the prompt: Muse answered 23 of 28, Qwen 17 of 28. Not in the prompt: 1 of 24 each. So the loss is before the model: 11 never written down, 13 written down and not picked. Never said (8): Muse admitted 8 (one by a wording the first pattern missed, now accepted), Qwen 2 and invented the rest. All 240 turns saved, none failed; 141 to 253 facts a story.
  One run each, one window size, English, no group, no model switch in the middle of a story (the same memory was read by two models instead). The first pass at answering was thrown away: LM Studio unloaded Muse part way, so questions are now asked apart from the telling (`--resume`), one loaded model at a time.
  Seen in passing: `deeds_office` reached a reply with its underscore; "is the answer in the prompt" is a pattern match, so a right word under the wrong person counts as in.
- **Story recall: old lines shown again, word for word. Passes its mark; off until ordinary play is checked** (31 Dec 2026, `lib/chat/recall.ts`, `RECALL.on`). The browser holds the whole chat, so nothing new is stored: the lines this character heard that have left the window are scored against the newest three lines (rare shared words count most, the newest line in full, the two before at 0.4) and the best four go into the notes under "Said earlier in this story, word for word". No model, no embeddings, no table. Same four stories, same memory as the entry above (`--resume`, nothing told again), window 4,096:
  | of 52 out of view | in the prompt | answered, Muse 30B | answered, Qwen3 1.7B |
  |---|---|---|---|
  | before | 28 | 24 | 18 |
  | 40 fact places instead of 20 | 30 | not asked | not asked |
  | recall, 4 lines | 45 | 42 | 32 |
  | detail (17) | 12 to 16 | 9 to 16 | 7 to 12 |
  | changed (11) | 6 to 10 | 4 to 8 | 1 to 5 |
  | exact wording (10) | 2 to 7 | 3 to 6 | 3 to 5 |
  | promise (6) | 6 to 6 | 6 to 6 | 5 to 5 |
  | where or what at a past moment (4) | 0 to 3 | 0 to 3 | 0 to 3 |
  | limit or stop word (4) | 2 to 3 | 2 to 3 | 2 to 2 |
  The mark was 10 more in the prompt than more fact places gives: 15 more. Never said (8): Muse admitted 8 (7 before), Qwen 4 (2 before). Other settings, prompt only: 3 lines 44, 4 lines with the other half of each exchange 45, 6 with it 49. Four was chosen on harbour and winter alone (24 of 26); letters and slowburn then gave 21 of 26.
  **What it costs.** 300 to 410 tokens a turn, and old lines drop in steps of an eighth of the window, so the lines in view went from 23, 15, 19, 19 to 15, 15, 12, 12. In a 4,096 window that is up to a third of the recent conversation. Something is shown on every turn, also when nothing was ever said about it (all 8 never-said questions got four unrelated lines); a floor under the score did not separate them and was left at 3.
  **Not known.** Every question here names its subject, which is what a word search is good at; a turn that does not ask anything was not measured at all. Whether four old lines a turn pull a story back to old scenes or start loops needs `rp-soak.mjs` with it on, twice. One run each. The 7 still missed: 4 exact wordings and a town asked for by other words than it was told in. Muse with the line in front of it still answered two changed places wrongly. The inspector's "why did you say that" does not list recalled lines yet (`assembled.recalled` carries them).
- **Dice rolled in code, narrated by the model** (1 Jan 2027, `lib/chat/dice.ts`; first piece of the game master in `plan-missing-features.md`). `[roll d20+3 vs 15]` in a line, or `/roll d20 …`, is rolled in the composer before the line is sent and written into it: `[rolled d20+3 vs 15: 9 + 3 = 12, fails]`. Nothing new is stored: the result is message text, so history, memory and export have it. A mark that cannot be read sends nothing, so a line cannot be half rolled and sent again. Up to 20 dice of 2 to 1,000 sides; the die is `crypto.getRandomValues`.
  `dice.mjs`: 8 attempts of mine (4 written as if the thing had already worked), each with a forced pass and a forced fail, with and without the `chat.dice` note, two samples, through the app's reply engine; the 4B judged each reply alone.
  | | roll obeyed, judge | failed rolls narrated as failures, read by hand | speaks of dice |
  |---|---|---|---|
  | Muse 30B, note on | 27 of 32 | 16 of 16 | 0 |
  | Muse 30B, note off | 26 of 32 | 15 of 16 | 1 |
  | Qwen3 1.7B, note on | 20 of 32 | not read in full | 15 |
  | Qwen3 1.7B, note off | 16 of 32 | not read in full | 8 |
  So the result in the line does the work, and the note is not shown to matter: one reply of 16 (a ledge crossed "easily" after a failed roll, the user's own words copied). It stays because it costs about 90 tokens on roll turns only, but nothing here proves it. The 1.7B obeys neither: it writes your line again, bracket and all, or carries on as you. **The judge is wrong about one reply in six** on Muse (a slip and a rescue read as "worked", a pass stamped through read as "failed"), so the hand count is the one to trust and the judge column only says the two arms are alike.
  Not done: a roll inside a whisper is refused; lines said on a call are not rolled; the result is shown as plain text in the chat; nobody but you can roll (a character's own attempt has no die). Scenes and prompt are by the same hand. Tried in a browser on a throwaway database: `[roll twenty]` is refused with the hint and nothing is sent; `[roll d20+3 vs 15]` went out as `[rolled d20+3 vs 15: 11 + 3 = 14, fails]`.
- **Start here: a first-time guide** (1 Jan 2027, Ronan: "a first-time user's guide that shows them where settings are, getting set up, what's what, how they can configure it"). A sidebar section, opened by itself once per browser. Seven steps (chat model, memory model, persona, demo story, own characters, pictures/voice/texts, backup), the first five with a live Ready mark read from this computer, each with a button to the place that does it and a wiki link; then a list of what each sidebar section is for. It sets nothing up itself. Seen in a browser on a throwaway database: opens by itself, marks right for that machine (chat model found, memory model not), **Open Memory** lands on Settings, Memory. Not seen: a truly empty browser with the demo story (the test browser had old test chats cached), and the guide page itself at phone width.
- **Dice are an option** (1 Jan 2027, Ronan: "Dice is an option as well, it should be something that can be configured, same with a DM/GM type deal"). Settings has a **Game** tab: dice off by default; when on, which die a plain `[roll]` uses (d4 to d100) and whether the model is told the result is final. Kept in this browser like the memory gate. With dice off a `[roll …]` line is sent as written. The game master's switches go in the same tab when it is built, off by default too.
- **World events that start and end** (1 Jan 2027, `lib/chat/worldEvents.ts`; second piece of the game master; Ronan: "Push it and continue"). Optional: Settings, Game, off by default. `/event a storm rolls in for 6` starts one that lasts six of your lines; without a length it runs until `/event end`; a list in Settings can start one by itself about every N lines when nothing else is going on. An event is two ordinary lines of yours, `[Now: …]` and `[Over now: …]`, marked `worldEvent` and shown as a centred line. What is going on is worked out from the lines each turn, so nothing new is stored and history, memory, export, branch and undo carry it. The model never starts or ends one.
  `events.mjs`: 6 events of mine, each started, played two lines, ended, then a line of yours that does not mention it; with and without the two reminders in the prompt (the bracket lines are in the chat either way); two samples, Muse 30B, the 4B as judge.
  | | shown in the reply when it begins, judge | written as still going after its end, judge | the same, read by hand |
  |---|---|---|---|
  | reminders on | 10 of 12 | 2 of 12 | 0 of 12 |
  | reminders off | 9 of 12 | 6 of 12 | 4 of 12 |
  So the reminder after an end earns its place (rain "eased to a drizzle", "till the fog thins" without it; "now the rain's stopped", "the pass is quiet again" with it). Starting is noticed either way. The judge counted an ending being described ("the fog lifts") and leftovers ("still wet") as still going, hence the hand column.
  Not known: only one model and 12 runs an arm; scenes and prompts by the same hand; events longer than two lines, two events at once, and groups were not played. Memory may still keep "it is raining" as a fact after the end: that is the expiry trial. Not built: events per scenario (the list is per browser), an event only some characters witness.
  Tried in a browser on a throwaway database: the switch in Settings, Game; `/event the power goes out across the harbour for 1` put the line in the chat; after one line of mine the app added the Over line before the next. No model was loaded there, so no reply was read in the browser.
- **A narrator, as an option** (1 Jan 2027, `lib/chat/narrator.ts`, `narrate` in `generation.ts`; third piece of the game master; Ronan: "Continue"). Settings, Game, off by default. `/narrate` writes what happens next in the world; `/narrate the ferry arrives` says what; with its second switch it tells an event you start with `/event` before anybody answers; with a number it speaks after that many of your lines without it. It is not a character: its own prompt (`chat.narrator`, editable), the chat's model, no memory, no feelings, and it reads only what was said aloud in the scene (no texts, calls or whispers). Its answer is an ordinary line of yours, `[Narrator: …]`, marked `narrator` and shown centred, so history, memory, export, branch and undo carry it. Nobody answers a `/narrate`: the next line is yours.
  `narrator.mjs`: the 6 scenes of `events-scenes.json`, once left to itself and once told the scene's event, two samples, Muse 30B, the 4B as judge, and every passage read by hand.
  | | written | writes for you | speaks for the character | told what happens and brings it about |
  |---|---|---|---|---|
  | 300 tokens | 20 of 24 | 0 | 0 | 11 of 12 |
  | 900 tokens | 24 of 24 | 0 | 0 | 11 of 12 |
  The four empty ones were Muse thinking until its 300 tokens ran out (it thinks whatever it is told), hence 900. By hand on the second run: no passage names you or uses "you", none has a quotation mark, they average 194 characters; the one miss built up to the flogging (a frame carried in) without showing it. Left to itself it brings small things (a cart, a flock, a traveller at the door).
  Not known: one model; scenes and prompt by the same hand; not played in a group, not over a long chat (does it repeat itself, does it drag in the same cart), and what memory makes of narrator lines, which it reads as yours. Not built: the narrator telling an event that starts by itself or ends; a narrator per scenario; streaming its words as they come.
  Tried in a browser on a throwaway database with Qwen3 1.7B: `/narrate a fire alarm goes off down the corridor` put a centred Narrator passage in the chat, nobody answered it, and the footer shows the hint. The small model had the character freeze with her breath caught: it describes the character more than the rule allows, where Muse did not.
- **Memory across chats, by link** (1 Jan 2027, `lib/chat/linkedChats.ts`; plan 2 of `plan-missing-features.md`; Ronan: "Push both and continue"). A chat can name other chats (`linkedChatIds`, ticked in the inspector's Memory tab, "Other conversations"); a character who is in both gets 8 facts and 2 scenes from each (three chats at most) through the ordinary retrieval, under "[From Your Other Conversations]", which says it is not this scene. Read at prompt time, never copied: unlinking removes it at once, and undo, branch and Clear chat in either chat are untouched. By hand per chat, my choice; the plan's open question (one switch per character) was not put to Ronan first.
  `linked.mjs`, on a copy of the database where `far-recall.mjs` told its four stories: a new chat with the same character, two lines in, the 52 questions asked there linked and unlinked; Muse 30B, 8,192 window, no embeddings (Ollama off, so ranking was by words).
  | | answer in the prompt | answered | never said, admitted |
  |---|---|---|---|
  | unlinked | 0 of 52 | 0 of 52 | 8 of 8 |
  | linked | 21 of 52 | 22 of 52 | 8 of 8 |
  Per story linked (of 13): harbour 6 in the prompt and 7 answered, letters 4 and 4, slowburn 7 and 7, winter 4 and 4. When the answer was in the prompt it was given 20 times of 21. Unlinked, the character denies it ("I have no daughter"); linked, "Ysolde". The told chats' rows (facts/cards/promises/core) were the same before and after on all four. The size was picked on harbour and letters (5 facts and 2 scenes gave 16 of 52; 8 and 2, 21; 10 and 3, 24; 20 and 3, 26; facts alone, 5 gave 9): scenes carry most of it. In the same chat the stories reach 28 of 52 with 20 facts, so a link gives about three quarters of that for about 320 tokens of memory a chat.
  Tried in a browser on a throwaway database: the tick saved here and on the server, and the route answered for the linked demo group chat (empty, it has no memory).
  Not known: I wrote the stories and had seen every question; with embeddings on; a linked group chat (the code path holds `known_to`, not played); two linked stories that contradict each other; whether a character then says it and this chat's memory keeps it as its own (it will, that is the ordinary path); three links at once in a 4,096 window, where the block is the first thing dropped.
- **Chats and presets from other apps** (1 Jan 2027, `lib/import/chatFile.ts`, `readChatIntoMemory` in `generation.ts`; plan 1 of `plan-missing-features.md`; Ronan: "Yes start"). Dropped anywhere or picked in the Library: a SillyTavern chat file becomes a chat with the character of that name in the Library (refused when nobody, or two, have the name); our own chat export comes back as a new chat; a SillyTavern preset becomes a preset with the settings we also have, and the message names every key left out. An imported chat has no memory: the inspector's Memory tab shows **Read this chat into memory**, which sends the same settle request a live reply sends, reply by reply from the start, with a bar and Stop, and carries on from where it stopped.
  `read-import.mjs`: the harbour story (60 exchanges) out through the exporter, back through the importer (checked line for line), read into memory on the 4B, then its 13 out-of-view questions as `far-recall.mjs` counts them.
  | | time | facts / cards / promises | stored | in the prompt |
  |---|---|---|---|---|
  | played live (31 Dec) | | 141 / 30 / 13 | 12 of 13 | 9 of 13 |
  | read, one request a reply | 408 s | 143 / 23 / 21 | 13 of 13 | 9 of 13 |
  | read, one request for four replies | 122 s | 75 / 19 / 16 | 10 of 13 | 6 of 13 |
  So reading reply by reply gives what playing gave, at about 7 s a reply here, and the faster way loses half the facts: `READ.every` stays 1.
  Tried in a browser on a throwaway database with hand-written files: the chat opened with its five lines under June, the panel read its 3 replies and memory then held "has_brother Tobias" (and a wrong "located_at shed", the extractor's ordinary kind of mistake); the preset arrived with seven settings and its main prompt; a chat with an unknown character was refused with the reason.
  Not known or not done: a real SillyTavern file from somebody's disk (mine were written by hand from its format); group chats from SillyTavern (refused); one story, one run each; a 4,000-line chat (hours; only stop and carry on was built, and the tab must stay open); reading while you also play in that chat; our own export's pictures and stored memory are not brought back; our zip export (a chat with pictures) is not read.
- **Story packages** (1 Jan 2027, `lib/cards/story.ts`, `lib/import/story.ts`; plan 3 of `plan-missing-features.md`; Ronan: "Push and continue"). **Save story package** in a chat's Export dialog writes the Library archive layout plus `story.json` (cast, persona, lorebooks, setting, first line, second reply; by name). Dropping it adds what is missing and opens the chat. No model is involved, so there is nothing to measure on one.
  Tried in a browser, two throwaway databases: the demo group chat saved as a package (4 cards, 21,915 bytes), dropped on an empty library: Elias and June, Nora as who you play, the Port Ellery lorebook, the setting and Elias's first line, chat open. Dropped again: still 2 characters, 1 persona, 1 lorebook, 1 chat.
  Decided without asking: import starts the chat at once (the plan said "offers Start"); a second import opens the chat the first made only while you have not written in it, after that it makes a fresh one; the pieces are matched by name, and a name that is there twice refuses the start.
  Not known or not done: portraits (the demo has none, so a picture card was only covered by the existing archive tests); a package whose character differs from one of the same name you already have (yours is used, unchanged); saved first messages and presets are not carried; nobody else has opened one.
- **Story as chapters** (1 Jan 2027, `lib/chat/chapters.ts`; plan 4 of `plan-missing-features.md`; Ronan: "Push and continue"). Export → **Story in chapters**, a page or Markdown: the chat's lines under the scene titles memory wrote. No model. A scene ends at the first reply whose snapshot holds its card.
  `chapters.mjs` on a copy of `far.db`, the four told stories (121 lines, 7 scenes, 60 snapshots each, titles by the 4B): every one of the 28 scenes became a chapter, 15 or 16 lines each, plus "Since then" for the last 10 lines. Titles are readable ("The Heron's Secret", "Apology Delivered Sitting Down"), some are lists ("Cat, Stew, and a Map").
  Tried in a browser on a throwaway server over that copy: the letters story exported as a page (8 chapters, contents list, 121 passages, 42 KB) and as Markdown (same eight headings). A chat with no scenes comes out in one piece (unit-tested; its message in the dialog was not looked at).
  Decided without asking: a format of its own in the Export dialog, not a switch on the others, because a story drops the times and the boxes; chapters under 6 lines join the next; the scene summary is kept in the data but not printed.
  Not known or not done: a group chat with real scenes (the join rule is unit-tested, not played); a chat with pictures in this format (the media path is the web page's, not run here); chapter titles cannot be edited in the export, only in the inspector; no chapters view inside the app.
- **A model for each character** (1 Jan 2027, `lib/chat/speakerModel.ts`; plan 5 of `plan-missing-features.md`; Ronan: "Push and continue"). In a group a member can answer with a model of their own (`chat.memberModels`); `assemblePrompt` and `generateAssistantReply` read `modelFor`.
  `two-models.mjs`: the tavern story, 12 replies, chat on Muse 30B, Mei on Qwen3 1.7B, both loaded in LM Studio at once (`lms load` each). Model asked for and model that answered, read from every request: right 12 of 12 (Mei 3 on Qwen, Oskar 4 and Dorian 5 on Muse). Mei's replies took 0.4 to 2.9 s, the others 10 to 20 s. Mei on 1.7B writes as a narrator about herself and loses the thread, which is that model, and shows the two do not sound alike.
  Tried in a browser on a throwaway database (demo group): the box appears in the Character tab, the choice is saved on the server, the two-local-models warning shows, and June and Elias each replied. Which model each of those two requests named was not read there.
  Decided without asking: the choice lives on the chat per member, not on the character (a model is this computer's, a card travels); groups only; memory, narrator and pictures stay on the chat's model.
  Not known or not done: a cloud model next to a local one (no spending); two models that do not fit together (reload time on each change of speaker not measured); Ollama with two models; a story package or branch carries the choice along as part of the chat, not tried; the second reply (`chimeIn`) with two models, same code path, not played.
- **Journals and set times** (1 Jan 2027; plan 6 of `plan-missing-features.md`; Ronan: "Push continue"). Set times: `contact.wakeUps` (five at most), `decideWakeUp` behind every hard limit outreach has, a text marked `wake`. Journal: `lib/chat/journal.ts`, mode `journal` of the episode writer, `memory.journal`.
  `journal.mjs`, harbour and slowburn from `far.db`, 30 lines a "day", 4B, 10 entries each time. Three shapes tried, all read by hand:
  | asked for | what came back |
  |---|---|
  | a paragraph, plain | 10 of 10 the day's lines again, word for word, up to 660 letters; one began "The 2 to 4 sentences:" (my own example leaking) |
  | a paragraph, "your own words", copies refused in code | 0 copied, but four "I felt…" sentences and hardly an event; two entries told from your side |
  | `{ happened: [...], felt }`, entry written by code | 10 of 10 written, 0 to 20% copied, 3 events each in the character's "I", one sentence of feeling |
  In the last shape about 3 of 30 events are wrong (a healed wrist told as a lost hand; casks "carried back" when the buyer paid; one garbled). The same day asked twice: refused. Cards known only to the writer: yes. In that run my script called the player "Robin" where it could not find the name; the app always passes the persona's name.
  Tried in a browser on a throwaway database (demo, June): ticked the journal, **Write today's entry now** gave three events and a feeling in nine seconds, a second press said "That day is already written."; in the character editor "May contact you" shows **Set times** with a time and a note.
  Decided without asking: the journal switch is per character per chat (in the inspector), since memory is per chat; an entry is written for a finished day when you next talk, or for today on the button; set times ignore "wait at least" and follow-ups, because you named the time.
  Not known or not done: a set-time text going out was not watched (the rule is unit-tested, the runner step is not played; the console hook is development only); whether a journal card changes replies (retrieval offers it, not measured); a group; a branch from before an entry keeps the entry's text on the chat; 40 exchanges as real days; drift over weeks.
- **Chat text size and a background picture per chat** (1 Jan 2027; plan 8 part 1; Ronan: "Push and then continue"). `textSize` in the theme (13, 14, 16, 18 px as `--chat-text`), `chat.background` (an asset URL, shown under an 80% wash). Browser, throwaway database: Larger took the demo chat's text from 14 px to 18 px, and the pre-paint cache held it; a picture chosen in the side panel showed behind the lines and the server's chat row held its asset address. 891 unit tests pass.
  Decided without asking: no more built-in themes (nine accents and a custom colour exist); the size changes chat words only, not the whole app; the wash is fixed at 80%, with no slider.
  Not checked: a phone-width screen; a very busy or very bright photo under dark mode; the picture is not carried in a story package or a chat export.
  With this every plan in `plan-missing-features.md` is built except extensions and scripts, which are not planned.
- **The loose ends of the last two features, checked** (1 Jan 2027; Ronan: "Push continue"). No code changed but a new check.
  Set times, `set-time.mjs`, the real `outreachTick` against a throwaway server: master switch off → "off"; Do not disturb → held; two minutes before → held; at the time → a text marked `wake` on the text channel; five minutes on → nothing; next day ten minutes after → a second text. Two texts, as expected, on both models. Muse wrote "Slept? Storm was loud enough." from the note "ask whether they slept, the storm was loud"; Qwen3 1.7B wrote a two-speaker script ("Corin: Did you sleep?"), which is that model, as with dice.
  Journal in a group (browser, demo group, Elias): an entry of three events and a feeling, from the room's lines.
  Phone width (375 px), demo chat: nothing past the edge in the chat, the side panel sheet or with Larger text; a deliberately busy picture in dark mode at 18 px stayed readable, if noisy.
  Still not known: whether a journal card changes replies; journal drift over weeks; a set time while the tab is closed never goes (by design: it says so in the editor).
- **Security audit and fixes** (1 Jan 2027; Ronan: "Do a code security audit", then "Fix them"). Four read-only reviewers by area, the top findings re-read in the code; the full list with how each is used is in `reports/security-audit-2027-01-01.md` (untracked). One high (a restored backup could carry a trigger that put another folder back into `builtin:model` / `voice:runtime`, and a program would be run from it), seven medium. Fixed: items 1 to 8 of that list, and of the low ones the import size limit, the voice token, and a dropped persona no longer becoming you. Rules are in `AGENTS.md` ("What comes from outside is data").
  Seen: 901 unit tests pass (10 new, each an attack, one restoring a tampered backup for real); on a rebuilt throwaway server the page headers are sent, cross-site reads of `/api/background` and `/api/backup` answer 403, all three folder routes refuse a network share, a card with an outside picture address is stored without it; in a browser a dropped JSON card made no request to its tracker address, a frame of the app was blocked, chats and a background upload still worked.
  Not fixed, on purpose or for later: secrets are not bound to their name (needs a new stored format; both ways to move one are closed); `/api/comfyui` is limited only in password mode (limiting it always could break pictures right after the address is changed); Markdown exports carry model text as written; card text has no length limit; voice install pins only top-level packages; tokens on a command line; password mode over plain HTTP has no attempt limit; `npm audit` reports 9 in developer-only tools.
  Not run for real: a program on a network share, ComfyUI receiving a non-picture upload.
- **The open security items** (1 Jan 2027; Ronan: "Fix the open items left"). Fixed, each with a test in `securityAudit.test.mjs`: secrets sealed with their name (v2, old ones read and rewritten); wrong passwords paced; card text capped (`CARD_CAPS`); Markdown exports made inert (`md`). 905 unit tests pass.
  Seen on a throwaway server in password mode: the right password 200 in 0.07 s; eight wrong guesses at once answered 0.01, 0.5, 1.0 … 3.4 s apart, the right one during that still 0.003 s; sixty at once gave 21 refusals and 39 "too many" unread; after 12 s the right one worked; `/api/comfyui` to another host refused.
  Left, and why: the voice install's inner packages are not pinned and the built-in model's token is on its command line (both need a real install to test, which is a multi-gigabyte download Ronan has not been asked for); 9 findings in developer-only tools need `package-lock.json` changed, which stays out of commits; password mode over plain HTTP still sends the password readable on the network (use it on a network you trust); `/api/comfyui` is limited only in password mode.
- **Full test on real models** (1 Jan 2027; Ronan: "do a full model test looking for broken or not working properly"). Throwaway databases, Muse 30B in LM Studio for replies, the 4B memory model in Ollama, ComfyUI for a picture.
  What ran and what it showed: `rp-soak` lantern 34 of 34 replies, none failed or cut off, repeated over a fifth 0, knew 6 of 6; tavern (group, whispers) 20 of 20, knew 3 of 3, no secret said aloud. `dice` 14 of 16 with the note, 13 of 16 without, by the judge (read by hand: one real miss). `events` begun 6 of 6; the two the judge called carried on both treat the event as over. `narrator` 12 passages, 0 empty, wrote for you 0, spoke for the character 0. `set-time` 2 texts in 2 days, limits held. `two-models` right model 7 of 7. `journal` 5 of 5 written, a written day refused. `chapters` and `linked` (21 of 52 in the prompt linked, 0 unlinked, nothing written) as before. In a browser: every section and Settings tab, no console errors; all six export formats and a story package for a solo and a group chat, and each dropped back in; backup, delete a character, restore; Write with AI to a saved character; a live chat, a failed reply shown as failed and regenerated; a live group turn to the right speaker; `/image` drew and showed; nothing past the edge at 375 px.
  Found and fixed: (1) your promise given in so many words was filed as a plain fact when the character answered with an "I'll" of their own: 0 of 2 kept, now 3 of 3 on the real extractor and in a live group chat (`saidOutright`); a bare "I'll" is still the model's to notice (2 of 3). (2) Exported files and backups were dated by UTC, so tomorrow every evening here (`today`). (3) The sidebar's GPU, VRAM and RAM rows were placeholders that never showed a number: now VRAM and RAM from ComfyUI, hidden without it. (4) A new chat took the first model in the list, a 0.5B one here: now the model last chatted with. (5) The sidebar named an LM Studio model as if loaded when none was.
  A fault of the test, not the app: Muse at `--gpu 0.9` and the memory model no longer fit on the 24 GB card together with what else was open, and memory timed out; at `--gpu 0.8` it did not happen again, but two replies still waited minutes for their first word. The app says nothing when the card is full.
  Not run: voice (not set up here), Comic-it, card art, clips, phone calls beyond the set-time text, OpenRouter (costs money), `read-import` and `far-recall` (long; unchanged code).
- **Calls, Comic-it and card art on real models** (1 Jan 2027; Ronan: "Test voice, Comic-it, card art and calls"). Throwaway database, Muse for the calls, the 4B for the comic script, MOSS in ComfyUI.
  Calls, through the engine (`tests/memory-eval/calls.mjs`, new) and on the call screen in a browser: refused while Contact & media is off; you ring, a second call refused, they pick up and speak first, lines and captions on the phone, nothing else reaches out meanwhile, hang up logged with its length; what was said on the phone is known afterwards in the room; they ring (the real tick, dice fixed), declined is logged as theirs and they do not ring again five minutes on; answered two hours on; left to ring it becomes a missed call after 30 s and marks the chat unread; a fourth call in a day is held. Every step right.
  Found and fixed: (1) picking up your call, she said her last line from the room again, word for word (2 of 2 calls). A `chat.call-pickup` note for that one moment: 3 of 3 now answer the phone ("Lantern. Speak."). (2) A card with "No border" came back in a gold frame; after `noBorder` and a figure box that reaches the edges, art to the edges (one card each, seen by eye).
  Worked as built: Comic-it drew a five-panel page with lettered balloons from a chat holding a phone call, kept it as an asset and wrote the recap; a card was drawn by MOSS with the name lettered, and the downloaded file is 744 x 1039 at 300 DPI with the card inside.
  Seen, not changed: the comic drew the two people on a phone call in one room (the script model put both in the panel).
  Voice: not set up on this computer, so only the refusal was seen ("Voice is not set up yet"). Testing it means Set up, which downloads several GB; waiting for Ronan's yes.
- **Voice on this computer** (1 Jan 2027; Ronan said yes to the download). Set up from the app into `FableChat Voice` next to the app, VibeVoice 1.5B, 11 GB on disk in all.
  Found and fixed: setup stopped at the tokenizer with "A required privilege is not held by the client". `huggingface_hub` finds out whether Windows lets it make links while its other download threads already assume it does; the tokenizer is now fetched one file at a time (`max_workers=1`). Setup run again on the same folder finished and spoke its test line.
  Worked as built (throwaway database pointed at the same folder): one voice 3.1 s of sound for a 10-word line in 3 s; narrator and voice as one 7.1 s clip; an empty line refused; a character with no voice says so; Play on a reply made the clip, kept it on the message, and a replay started in 0.1 s; read aloud spoke a new reply when it finished; with the narrator on the same reply was made again under a two-voice key; a 21 s sample uploaded with the permission tick and Preview spoke in it. Graphics memory 7.6 GB with the model loaded.
  Not checked: what the words sound like (nobody listened; only length and loudness were measured), voice on a phone call, the 7B model.
- **Spoken calls** (plan-voice V6; 1 Jan 2027, Ronan: "keep going on the project"). A line on a call that is still on is spoken in the character's voice without read aloud being on (`speaksUnasked`), hanging up stops it, and the call screen's note now only shows for a character with no voice. Seen in a browser on a throwaway database: read aloud off, call placed, first line played 7.3 s after ringing and was kept on the message. Not pressed: answering a call they place (same path), and whether hanging up cuts a clip mid-word (the code stops it; nobody listened). The 1.7B used for this said your old line back on pickup; Muse does not (3 of 3 earlier today).

## Voice notes from characters (1 Jan 2027)

Ronan: "Push and continue". Spoken calls pushed (`8d7e279`). Next in plan-voice was V5.

Built as photos are: a tick in the character's editor (**May send you voice notes**), off by default, under the Contact & media switch; the model is told it may (`chat.voice-note-offer`) only when that tick, a voice on the character and an installed voice runtime are all there. A `[voice note: words]` line on its own is taken out of the reply and spoken by the voice server in their voice; the clip is an `audio` attachment with the words under it, and a `sent_voice_note` fact. With review on, the words wait for you first.

Seen in the browser on a throwaway copy (1.7B chat model, demo voice): asked by text, a 3.7 s note arrived about 25 s later with its fact; Redo with new words made a 3.5 s one. Not tried: review on a first take, a group, Muse. Nobody listened. Known gaps: a chat export leaves audio out; a redo leaves the old note's fact beside the new one; yours by microphone needs speech-to-text and is not built.

## Group scenes played through (1 Jan 2027)

Ronan: "Continue". plan-voice V7 asked for a group exchange as one clip with up to four voices. Built as playback instead: every reply already keeps its own audio, so one clip would be a second copy that goes stale when any reply is edited. **Play the scene from here** on a group reply plays it and each reply after it until your next line (past a narrator passage or a world event), each in its own voice; the next reply's audio is made while this one plays (`makeSpeech`, which `playMessage` now uses too). Seen on the demo group: three clips in order, the third starting as the second ended; Stop ended the scene. Nobody listened. Also: recording a voice note again now replaces its fact (`factId` on the attachment), not re-run in a browser.

## Four known small gaps (1 Jan 2027)

Ronan: "Fix the known small gaps" (the list given after the voice work).

1. **Chat export left voice notes out.** They now go with a chat in every format that carries media (a player in the web page, a file in the zip, a named line in plain text), with their own tick in the dialog. Read-aloud audio of replies still never goes. Unit-tested; the dialog was not opened in a browser.
2. **Comic-it drew a phone call as one room.** Decided in code now (`markApart`); two real pages in `docs/comic-it.md`.
3. **Nothing said the graphics card was full.** The sidebar's VRAM line turns amber with a sentence under it when under 1 GB is free (`cardIsFull`). Only ComfyUI can tell us, so with ComfyUI off there is still no warning. Not seen on a full card.
4. **Voice install's inner packages not pinned.** `voice/constraints.txt` is the freeze of the working install and setup passes it to both installs. A dry run against the installed folder changes nothing. A setup from an empty folder was not run (a download of several GB: needs his yes).

Left: the 9 advisories in development tools (eslint's parser, minimatch, semver; `npm audit fix` would fix them). That downloads packages and changes `package-lock.json`, which he has said to keep out of commits, so it waits for his word.

## Development-tool advisories (1 Jan 2027)

Ronan: "Push it and fix the advisories" (asked whether to download updated packages and commit the changed `package-lock.json`: yes, this once). `npm audit fix`: typescript-eslint 8.72.1 to 8.79.0 with its minimatch, semver 6.3.1 to 6.3.2 and 7.8.0 to 7.8.6, js-yaml, ts-api-utils. 19 packages, all used for checking code, none in the running app. `npm audit` now finds 0. Lint, types, 918 tests and the build pass on them.

## README and guide pages checked (1 Jan 2027)

Ronan: "Check readme and wiki". Read every page against the code. Wrong and now corrected: calls "captions for now" and voice notes "next" (README, three places); the test count (565, now about 920); the Settings tab list without Game; two guide pages saying the chat model writes memory (the memory model does); a second "Updating" section telling people the launcher rebuilds by itself (it never does); "no speaker buttons" for voice not set up (only the header button hides); image looks "not exported" (they travel in the card). Added: voice notes, spoken calls, scene playback, Write with AI, Sort with AI, whispers, Second reply, Promises, the full-card warning, Story in chapters in the export list.

The wiki on GitHub was last published 13 Nov 2026. It lacks `Stories-and-Game` and everything since, but it held two sections `docs/wiki` had lost: **A card to share** and **Comic pages** (with the comic LoRA line). Both are back in `docs/wiki`. Before publishing, links need their `.md` taken off, as the published pages have them.

## Time between texts (1 Jan 2027)

Ronan: "Keep going on the project". Took D7 of `plan-contact-media.md`, the one optional piece left there that is about what the model is shown. A text sent two days after "text me the second you are out" arrived as if a minute had passed: nothing in the prompt carried the time.

Built as a switch, off by default (Settings → Contact, `realTime`). Code reads the lines' timestamps and the clock; no model is asked. A text or call line three hours or more after the line before gets `[the next morning]` in the history, a `[Time]` note says the day and part of day and that time went by, and the stale story clock is replaced for that prompt. Nothing stored, so branch, undo and export need nothing.

Run, real engine on a throwaway database, a text exchange dated two days back and a new "hey. you around?":
- qwen3 1.7B: prompt right; the model echoed the line back (it does that with or without).
- Muse, the same captured prompt five times with the note and marks, five with them taken out. Without: "good luck. don't talk too much" (the interview as still ahead) once, "interview done yet?" once. With: none as still ahead; "What did the museum say?", "Did you get it, or are we doing the long silence thing again?".

Five a side is small: it shows the direction, not a rate. Not seen: a character writing first after a silence (`gapSince`, unit-tested), a call, a group.

