NEXT: From the checkout run `node --import ./tests/unit/loader.mjs .git/gate-a.mjs` to repeat the local probe. Stop for approval before Phase 1.
# Cognition Gate A | 23 December 2026

Baseline master 427bce8fd549991562133d0c69deef043f888338 clean, one local docs commit over origin/master. Only master available locally. Origin https://github.com/Fablestarexpanse/CharacterBinderChat.git. Node 25.5.0, npm 11.1.0, Windows. The external proposal stays in Downloads. This audit takes priority over the earlier attention experiment in docs/character-attention-handoff.md.

## Decision

Put evidence and ordering ahead of attention. Filtering only retrieved facts fails even on an empty graph. Keep the two drawers. No app changes, migration, model startup or live chat access. The earlier setup and attention note remain intact.

## Observed failures at this revision

| Synthetic check | Result |
|---|---|
| Nora told June “The letter is in locker KESTREL-417.” Elias returned before June showed anxiety (e11). At e12 June said “Nora told me she hid a letter.” | Four independent fresh chats. The actual outgoing Ollama message arrays for **both** characters at **both** turns contained Nora's original line, including the code. Both saw the visible action and the later disclosure when present. All four recall queries included the code and triggered HIDDENLORE. Elias should have received only the action at e11, then June’s account without a location. |
| Flush a pending June reply while Elias is away, or after he returns | Alone, no participants or speaker names were sent and the test fact stored [] (public). After return the same secret got June, Elias and player as witnesses. Both then retrieved the fact. With June absent and Elias explicitly requested, the reply was still assigned to June, the first member. |
| Separate empty transcript with distinct markers in an episode, reflection, nickname and June’s promise | All four markers reached Elias’s assembled system prompt. Cards were seeded through store methods and promises mirrored into core. No private audience field exists on these rows. |
| June looks anxious, Elias promises to wait | Captured extraction prompt retained both names. Episode and core prompts labeled both lines Elias. |
| Repeat the same +4 trust extraction. Separately hold an older rewrite for 40 ms | Trust became 4 then 7.84. Newer summary NEW was replaced by OLD on completion. Real store, synthetic outputs. |
| Save e11 snapshot then insert e12 card in the same second | Branch contained e12 with approximate=false. In a separate no-snapshot rewind with an early cutoff, no cards survived but live FUTURE core did, approximate=true. |
| Regenerate before flushing at assistant counts 8 and 24 | One batch each after two chat generations. 3 and 4 background POSTs respectively, plus snapshot. Payload lengths 9 and 16. This cancellation control worked. |

## Reproduction and measurement boundaries

From the project root in PowerShell, after checking package.json and lib/db/index.ts:23–44 (default data/fablestore.db opens with housekeeping), use:

~~~powershell
$env:FABLE_DB_PATH=':memory:'
npm.cmd run eval:gate
node --import ./tests/unit/loader.mjs --test tests/unit/branch.test.mjs tests/unit/extractor.test.mjs tests/unit/retrieval.test.mjs tests/unit/groupSpeaker.test.mjs tests/unit/groups.test.mjs
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/unit/loader.mjs .git/gate-a.mjs
npm.cmd run lint
npm.cmd run typecheck
~~~

29 passed, 0 skipped or failed. Offline gate replay 499 exchanges, 312 productive, zero skips (shortest 45 content words). Lint and typecheck exited 0. Keep the gate optional. The temporary script and gate-a.log are local to this checkout, outside tracked source. Node initially raised ERR_MODULE_NOT_FOUND for next/server. A process-local resolver maps it to next/server.js.

The probe drives Zustand, real generation, core GET and in-memory SQLite. It intercepts all fetches, captures chat requests and task bodies, acknowledges POSTs and invokes writers separately. Branch tests invoke database functions directly. No background routing, HTTP transport, browser persistence or real inference was timed. The first embedding request returned a synthetic 503 and subsequent attempts used cached fallback. One ordinary reply sent one chat request, one extraction and one rewrite request, then a snapshot POST (no inference). No automatic model retry measured. Direct input roughly 250 tokens, e11 June/Elias 314/317, e12 326/330, using ceil(chars/4)+4 per message. Four single-fact extractor samples 2.06, 0.98, 0.98, 0.79 ms with stub responses, excluding the idle delay. Live model latency, actual tokenization, embedding throughput, answers, paraphrase leakage and 1,000-turn recall remain unmeasured.

## Source trace and risks from inspection

Paths below are relative to the recorded revision. These are code observations unless exercised above.

- **Send and presence.** components/chat/ChatInput.tsx:86–99 flushes before adding the new line. A parsed text recipient goes to generation. lib/store/slices/chats.ts:181–201,404–428 stores messages and toggles current absentIds. lib/types.ts:140–171,221 has no historical audience. lib/chat/generation.ts:93–135,301–314 uses the direct character for one-to-one and fewer than two present, otherwise explicit choice, earliest name, rotation. Group identity must survive attendance changes.
- **Read.** lib/chat/generation.ts:55–57,165–205,226–291,360–388 scans three lines (first 600 characters) for recall and six for lore before fitting history. lib/chat/channel.ts:23–57 renders ready photos, texts and calls. lib/chat/lorebook.ts:13–55, promptBuilder.ts:52–85,183–212 and tokenBudget.ts:42–65 limit content without proving access. components/chat/PeekPromptDialog.tsx:55 shares assembly. Outreach currently uses one-to-one chats only (lib/outreach/runner.ts:62–116). Keep opt-in and quiet hours (rules.ts:61–110).
- **Recall.** app/api/chat/core-memory/route.ts:28–46 ensures character core, embeds context, requests 20 facts, then splits **one five-card pool** into at most three episodes and two reflections, plus six shared-language cards. lib/server/retrieval.ts:64–65,113–128 filters witnesses before pins but :175 selects cards by chat. lib/server/coreMemory.ts:46–62 mirrors up to eight chat promises, five rendered. A private cue can therefore affect ranking even if history is trimmed.
- **Settle.** lib/chat/generation.ts:453–524 cancels only pending regeneration. One module-wide slot flushes on next send, next scheduled reply or 120 seconds. :532–668 rereads the live persona, roster and up to 16 non-error, non-image-job lines. Plain content drops channel, call events’ rendered text and attachment descriptions. No source revision accompanies these jobs. Promise.all launches writers concurrently. Snapshot after successful tasks cannot guarantee revision consistency. In-flight deletion, restart and cross-tab races still need tests.
- **Writers.** lib/server/extractionPrompt.ts:28–31 honors speaker. memoryExtractor.ts:164–174,203,270–311,370–399,426–449 uses one witness set, all chat entities, resolves IDs, applies facts and stats before awaiting embeddings, then commitments, shared language and story clock. memoryRewriter.ts:25–28,82–135 reads before inference and patches afterward. episodeWriter.ts:40–57 uses role labels, reflection uses character-filtered facts and chat-wide episodes. Preserve local routing and default-off chat fallback (backgroundModel.ts:35,125–149).
- **Durability.** lib/db/schema.ts:25–38,65–77,97–119 separates valid intervals and ingestion. lib/db/store.ts:396–432 deduplicates by subject, predicate family and object without audience. A later disclosure can be lost or a private correction supersede someone else's belief. Keep locks, pins and stat inertia. lib/chat/branch.ts:24–74 rekeys messages and spreads current chat state. lib/db/branch.ts:31–42,70–90,121–132,144–205 uses latest kept snapshot, inclusive seconds and live fallback. lib/db/transfer.ts:75–83,110–124 carries witnesses but copies cards and promises across chats.
- **Evaluation drift.** tests/memory-eval/long-chat.mjs:231–247,361–385 builds its own prompt and windows. longitudinal.mjs:195–216,328–332 queries without production context. Keep these for retention and add a real provider-boundary regression. See docs/extraction-gate.md and tests/memory-eval/README.md. No competing local feature branch found.

## Proposed checkpoints, pending approval

1. **Provenance and ordering.** First turn the delayed-roster probe into a failing integration test. Smallest change to try is capturing stable actor, channel, branch-local message revision and audience on acceptance in the existing message type and store. Pass frozen source references to deferred work. Separate context from new evidence. Do not freeze provisional streamed text. Then test server validation against durable state, per-chat ordered commits, stale rejection, retries, edit/delete, restart and regeneration. Coordinate browser-wins sync before validating. Use short transactions after inference, with an idempotency key per revision and task, and snapshot only completed revisions. Keep story time separate. Invalidate descendants of changed evidence without retaining deleted text.
2. **Visibility before release.** Filter per detail before windows, embedding, lore, preview, memory writers, media and recall. Separate owner transcript from character view. Never union mixed audiences. Fail closed on unsupported summaries, private calls and unknown legacy group evidence. Test e10–12, split narration, locked/pinned records, transfers, false claims and branch boundaries. Keep direct chat behavior. Do not ship Phase 1 alone as privacy protection.
3. **Later experiments.** Compare attention with rotation only after isolation passes. Six equal weights and neutral defaults need calibration. Keep direct requests and avoid extra ordinary calls. Then evaluate sourced beliefs, bounded recall, reflexes, goals, voluntary silence, consolidation and one-level social inference separately. Waiting should create no reply or inference job.

**Migration and rollback.** No schema changes here. Prefer additive versioned metadata and revision records over a second transcript. Test old backups, explicit transfer, restore, rollback and sync on copies. Preserve original owner history, quarantine uncertain derived group state, disclose reduced recall. Disabling attention must retain visibility checks. Older readers can expose restricted content, so rehearse restoring a verified pre-upgrade backup in isolation. No automatic full rebuild.

**Open decisions.** How does an author mark a private detail inside public narration? Should legacy group history require explicit owner review to reintroduce it? When no safe snapshot exists, prefer an incomplete branch with a visible warning over copying future state. Test those choices before release.

## Gate A clarification for the extraction window

Graft located a second trim in lib/server/extractionPrompt.ts:24–31. The client sends up to 16 messages. The fact prompt uses the last 12, while core rewrite and episode prompts can use 16. An offline check at 83435fa returned LINE_05 through LINE_16 only. Filter for visibility before both limits so hidden turns cannot crowd out permitted evidence.

~~~powershell
node --import ./tests/unit/loader.mjs --input-type=module -e "import {buildExtractionPrompt} from '@/lib/server/extractionPrompt';const messages=Array.from({length:16},(_,i)=>({role:'user',content:'LINE_'+String(i+1).padStart(2,'0')})); const p=buildExtractionPrompt({messages,characterName:'June',characterId:'june',userLabel:'Nora',userId:'player',knownEntities:[],participants:[]}); console.log(p.match(/LINE_\d+/g))"
~~~

## Gate A blast radius check

At 33de18b, `node --import ./tests/unit/loader.mjs .git/gate-a-radius.mjs` passed five assertions against the real prompt builder. With a promise followed by eleven filler lines, appending one private line displaced the promise and included the private text. With only visible messages but a synthetic private entity in knownEntities, the entity name still appeared. Removing both private inputs reproduced the control prompt exactly.

This happens whenever those inputs reach lib/server/extractionPrompt.ts:24–70. The roster comes from lib/server/memoryExtractor.ts:382–392. This proves exposure to the extraction model only. Whether that entity later reaches a character reply is unproven. Before shipping, repeat the comparison through production selection with a seeded private entity, a positive public control and an absent observer.
