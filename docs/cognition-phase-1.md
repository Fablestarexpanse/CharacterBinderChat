NEXT: Run node --import ./tests/unit/loader.mjs --test tests/unit/groupExtraction.test.mjs. Attendance checkpoint complete. After review, start the revision and ordered-write checkpoint with a failing replay test.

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

Still outstanding within Phase 1: stable source revisions, new evidence versus context, durable retry and invalidation after edits or deletion, ordered commits, consistent snapshot and branch cutoffs. The reverse-completion probe still ended OLD. No model, user database, migration or remote push was used.
