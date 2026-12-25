NEXT: Phase 1 is complete (A, B, C). Stop for review. Then Phase 2, visibility before release (docs/cognition-gate-a.md, checkpoint 2). Real-model check done with small models, not yet with the app's own memory model (Qwen3 4B, not installed here).

# Phase 1 · group attendance at settlement

First checkpoint covers event-time attendance and the pending reply boundary. Preserve existing direct chats. Later work still needs revision validation and ordered commits. Gate A probes used synthetic data only.
Red at 47268cb after correcting the synthetic persona fixture. Four failures. Lost Nora, absent witness list, absent June selected over Elias, Later included in earlier direct task.
Green on seven focused checks including in-memory extraction, JSON round-trip, regeneration, missing speaker, deleted pending reply and 24-reply cadence.

## What changed

Group messages carry the eligible roster and persona ID from when the line enters the scene. For streamed lines this means the opening of the bubble, before any tokens arrive. Text is read at settlement so edits made while pending still count. This is coarse attendance, not proof that someone saw a private text, photo or call. The existing JSON chat row holds the optional field. No SQL migration.

The memory job stops at its own reply ID and skips deleted targets. A single task cannot safely claim two audiences. Its context stops at the last change of roster or persona, or an unknown group line, before the existing 16-line limit. This can shorten context, including when attendance changes between a question and reply. Legacy lines remain in the transcript. Direct chat tasks keep their original shape. Preview and generation select only eligible group members. One member is sufficient.

## Evidence

- node --import ./tests/unit/loader.mjs --test tests/unit/groupExtraction.test.mjs passed 7/7 with intercepted network calls and in-memory SQLite. Baseline failed the initial four tests. The tests also cover empty eligibility, removing a pending target and keeping cadence across unknown lines.
- node --import ./tests/unit/loader.mjs .git/gate-a.mjs repeated the independent local probe. Both alone and return now stored [june, player]. The absent-lead case picked Elias and stored [elias, player]. Direct retained []. Earlier runs gave [] and [june, elias, player] for the first two cases.
- node --import ./tests/unit/loader.mjs .git/phase1-reopen.mjs wrote a synthetic chat via patchAppState into a disposable database. After close and reopen both members were present, while the earlier message still had June alone. This tests SQLite persistence only. No browser cache or pending-job recovery was simulated.
- npm.cmd test passed 611, failed 0, skipped 2 (python3 and sibling fable_drawer2 unavailable). npm.cmd run eval:gate replayed 499, 312 productive, zero skipped. npm.cmd run typecheck and npm.cmd run lint passed.

## Remaining risks

The Gate A probe still exposed the code to Elias through raw history and lore. A private claim can reappear in a later reply. Entity rosters, commitments and cards remain unscoped. This is not a release checkpoint. Reverting the reader would resume assigning live witnesses. Use synthetic chats until visibility is enforced.

Outstanding at the end of Phase 1A: stable source revisions, new evidence versus context, durable retry and invalidation after edits or deletion, ordered commits, consistent snapshot and branch cutoffs. The reverse-completion probe still ended OLD. No model, user database, migration or remote push was used.

## Phase 1B · ordered memory writes

Baseline b6f67bb reproduced trust 4 then 7.84 and NEW overwritten by OLD via the Gate A probe. Use one server request per accepted reply. Stage the same model calls outside SQLite, then atomically apply the validated revision and snapshot. Preserve standalone routes for existing tools.
Red: six settlement tests failed with an adapter invoking the old writers in parallel. Three submissions produced trust 11.5264 instead of 4. Failed sibling left trust 4. Edit, deletion and replacement did not reject.
Six server tests passed after validating app_messages in sequence alongside app_chats metadata. The first prototype incorrectly expected embedded messages. The receipt survives reopening and a failed sibling leaves trust unchanged.
19 focused checks passed including rollback and unsynced edit cancellation. Initial sandbox build failed creating the better-sqlite3 junction (Windows error 5).
Independent replay review reproduced post-commit replacement changing trust 4 to 7.84. New test failed with missing expected rejection. Also reproduced forged display speaker reaching both prompts despite valid actor IDs.

### Implementation and verification

The browser now posts once to /api/drawer/settle with the accepted reply ID, message references, channels, speaker IDs and assistant count. It cancels changed local evidence. The server queues per chat before choosing the background model. It gives the existing sync loop up to 6.25 seconds to catch up, checks durable messages, actors and attendance, then runs inference outside SQLite. It checks the saved evidence and core version again at commit. An earlier accepted line marks the end of context for the extraction prompt. This is a model cue, not proof that the model will never repeat a claim across distinct turns.

A short SQLite transaction writes the graph, core, scheduled cards, snapshot and receipt together. Receipt keys use chat, message and preceding line IDs plus a digest of the source revision. There is no second copy of the transcript. Conflict at an already settled position refuses another delta and reports that the previous memory remains. Manual core edits during inference win. Reopening a disposable database without the table preserved the existing summary and installed the new table. Purging chat memory removes receipts.

- Re-ran npm.cmd run build with permission for the Windows junction. Passed.
- Ran node --import ./tests/unit/loader.mjs .git/phase1b-http.mjs against the production Next server on loopback with a disposable FABLE_DB_PATH and a synthetic local HTTP responder. Three submissions, two model requests, trust 4, summary Accepted. The pre-fix three submissions reached 11.5264. The local probe lives outside tracked source.
- npm.cmd run test:api passed 28/28 on the same scratch server. Stopped the server afterward.
- New regression tests cover a replacement after commit, a wrong group speaker, a forced snapshot failure, a bad source ID, ordering, a synced edit, a client-side abort, deletion, retry, cadence, prior context and an upgrade. No real model, paid request or player database was used.

### Limits and rollback

Only the new automatic settlement path provides these guarantees. Standalone writer routes remain for existing callers. The queue is process-local. Receipts survive restart, unfinished jobs do not. A failed request can be resubmitted, but is not automatically recovered. Ordered writes use arrival order and reject stale older work if a later message already committed. The check cannot reverse committed memory after a deletion, regenerate a summary or recover unsaved changes from another tab. The preceding-line guard covers ordinary rerolls. It cannot identify arbitrary transcript rewrites. Avoid treating multiple changed IDs as the same logical turn without lineage.

Before release, test explicit invalidation of committed effects, branch and transfer handling of receipts, same-second branch cutoffs, restore and rollback. Old readers ignore the additive table and can double-apply effects. Rehearse on a verified copy before using real data. Existing group prompt leaks remain a Phase 2 issue. The Gate A local probe assumes separate HTTP tasks and is historical. Use the tracked tests above for the new client.
Final npm.cmd test result 628 passed, 0 failures, 2 unchanged skips (python3 and sibling fable_drawer2 absent). npm.cmd run eval:gate replayed 499 exchanges, 312 productive, zero skipped. npm.cmd run typecheck and npm.cmd run lint exited 0.

## Phase 1C · taking memory back, exact branches

Picked up by Claude from 12e0d26 on 24 December 2026. Where this section differs from "Limits and rollback" above, this one is current.

### What changed

- Each settled turn keeps, on its receipt, the ids and a digest of the lines it read (`lines`, `revision`) and a journal of the rows it changed (`undo`, `lib/db/turnUndo.ts`). The newest 20 turns of a chat keep a journal.
- Regenerating a reply that already settled takes its memory back BEFORE the new reply is written (`DELETE /api/drawer/settle`), so the new take cannot remember the old one. A reply still being read when it is discarded is refused at commit.
- Before a turn settles, the server takes back the newest turns whose lines were since edited or removed. Those lines then have no receipt, so they are read again as new evidence. Editing the newest exchange triggers this at once (`rereadAfterEdit`), and skips the extraction gate.
- Anything changed by hand after a turn survives taking it back: facts, cards and promises whose meaning changed, core memory field by field. A stat that has moved since loses only that turn's share.
- Snapshots carry marks (highest row ids, open promises, entities), so a branch is exact even when two turns settle in one second. Snapshots without marks still use seconds.
- Branching from the latest message copies live values, so hand edits since the last snapshot are kept. A branch from before anything was remembered starts fresh. It used to copy the live relationship and summary, which was the future. A branch inherits receipts and journals, remapped to its own ids.

### Decisions

- Only the newest turns can be taken back. An edit further back leaves memory as it is: undoing it would mean replaying every later turn through the model, and most old edits are typos. In a group, your line is read with the first reply after it, so editing it once a second reply has settled counts as further back.
- If the model is unreachable after an edit, the old reading stays gone rather than being kept as true. The lines are read with the next turn.
- 1B refused a new take at a settled position. That refusal now applies only to receipts without a journal (written by 1B, or older than 20 turns).

### Evidence

- tests/unit/invalidation.test.mjs: 14 of 15 failed before the change; the one that passed guards against undoing too much. All pass now, with 2 more in groupExtraction.test.mjs. Full run 645 passed, 0 failed, 2 unchanged skips. API 28/28. Build, lint, typecheck clean. Gate replay unchanged (499 exchanges, 312 productive, 0 skipped).
- Real app on a throwaway database with a stand-in model: two settled replies trust 7.84, Regenerate gave trust 4 with only the first reply remembered, an edit after settling kept trust at 11.526 and replaced the fact and summary, a branch from the first reply had trust 4 and nothing later.
- Backup taken, turn undone, backup restored: the turn is back, is not read twice, and can still be undone.
- Rollback: the code at 7d5fd31 opened, wrote to and branched a 1C database. 1C reopened it and took back only its own turn. A turn settled by old code has no receipt, so only 1C's own turns can be undone.
- Commit on a chat with 5,000 facts took 50.6 ms including the journal.

### Still open

- The app's own memory model (qwen3:4b-instruct-2507) has not been run: it is not installed on this PC.
- A branch made from a chat older than snapshots still copies live stats and summary, and is flagged approximate.
- Reinforced importance of an older card or fact is not rewound in a branch.
- Group characters can still see private information. That is Phase 2.

### Real-model check, 24 December 2026

One story on a disposable database, through the real settlement code: settle, settle, discard, new take, edit, branch. The discarded take was about a brother Marcus, a ruby necklace and Lisbon.

| Model | Rewind checks | What it learned |
|---|---|---|
| qwen/qwen3-1.7b, LM Studio | all passed | Learned Marcus and ruby, and none of it was left after the discard. After the edit, Philippa and the rowing club replaced the old wording. 4 to 8 s a turn |
| qwen2.5:0.5b, Ollama | all passed | Too small to be useful: it copied prompt text in as a promise. 1 to 6 s a turn |

- After each discard, memory equalled the state before that turn, row for row.
- The first LM Studio attempt failed with HTTP 500 and the retry worked. Probably two requests arriving while the model was still loading (not confirmed). In the app nothing is lost: a turn that fails has no receipt, so its lines are read with the next one.
- The quality of what small models write (a promise marked fulfilled too early, a summary that invents a harbor visit) is separate from Phase 1 and was not changed.
