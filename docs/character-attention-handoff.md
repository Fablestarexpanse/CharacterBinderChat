# FableChat handoff for Codex — character attention in group scenes

**NEXT:** The checkout is ready and the group baseline passes. Read AGENTS.md, then run the focused tests below. When implementation is requested, start with the offline experiment and stop for review after showing a real run.

This is a proposal. No character behavior has changed. The goal is for different characters to notice different details in the same scene, while the player keeps control of who speaks.

## The first question to answer

Can a clear character interest improve the automatic choice of speaker when nobody is addressed? Test that before adding memory queries, model calls or new settings.

Imagine a stranger enters a tavern. The player writes “There's a sunburst on that silver necklace.” The historian collects antique jewelry. The guard watches the door. If the guard would normally speak next, a useful experiment should be able to explain why the historian has more reason to respond. It must never invent a concealed weapon, assume the necklace is stolen, or give the historian information from a scene they missed.

## Where the current behavior lives

| Area | Read first | What matters |
|---|---|---|
| Group turns | [generation.ts](../lib/chat/generation.ts) | generateAssistantReply honors an eligible manual choice. pickSpeaker uses the earliest whole first or full name in the last valid user message, then rotates. nextSpeakerId also feeds the prompt preview. |
| Scene knowledge | [generation.ts](../lib/chat/generation.ts) | assemblePrompt builds speaker-specific dialogue roles. Extraction records witnesses. The fullHistory filter does not itself check attendance at each past turn. Verify visibility separately before reusing old dialogue. |
| Character signals | [types.ts](../lib/types.ts) and [retrieval.ts](../lib/server/retrieval.ts) | Cards have description and optional personality. Retrieval ranks memories for the prompt after a speaker is chosen. Keep both memory drawers scoped to the chat. |
| Photos | [userPictures.ts](../lib/chat/userPictures.ts) | An optional reader describes a sent picture once. A shared caption alone cannot establish who saw it. |
| Initiative | [outreach rules](../lib/outreach/rules.ts) | Existing story and timing rules govern proactive contact. Preserve consent, quiet hours and limits. |

## Step 1 — compare choices offline

1. Extend [groupSpeaker.test.mjs](../tests/unit/groupSpeaker.test.mjs) or add a neighboring test file. Capture the current choice for each fixture before testing the proposed choice.
2. Build a pure TypeScript helper using only a fresh public scene message and eligible characters supplied by the caller. Start with distinctive whole words shared with description or personality. Ignore common words and names. Return the candidate and the matching words, or no preference. Treat this as a hypothesis to test.
3. Compare both choices side by side. Keep the helper disconnected from live generation. No writes, model calls, extra dependencies or changes to the database, prompt or UI.

| Test scene | Expected result |
|---|---|
| Guard is next. Only the historian's card mentions “sunburst”. | Historian has a clear match. Show the word that triggered it. |
| Player selects the guard or addresses the guard by name. | Guard answers even if the historian matches. Manual selection wins over a different named character. |
| Historian is absent or deleted. | Historian is ineligible. |
| Both cards match equally, neither matches, or cards are blank. | Keep the existing rotation. |
| “Junebug” appears in a message. | It does not address June. |
| A private text, an earlier scene or a failed message contains the only clue. | No attention preference from that clue. |
| A card says “hates jewelry” or “knows nothing about jewelry”. | Inspect false positives. A word match cannot establish expertise or intent. |

**Review point.** Show the input, current speaker, proposed speaker, reason and any bad choices. Include a case where rotation is better. If the method cannot distinguish useful evidence from noise, keep rotation and document the failure. Commit the tested experiment separately and stop before changing live turns.

## Later steps, pending review

1. **Opt-in group behavior.** If the experiment helps, insert it only before rotation. Share the decision between generation and [Peek Prompt](../components/chat/PeekPromptDialog.tsx). Preserve direct chats, explicit choices, named replies and regeneration. Verify preview and actual speaker agree in the running app.
2. **Perception and memory.** Trace what a character can see through history, photos and retrieved facts. Test a character leaving, missing a secret and returning. Establish visibility before using memories, commitments or relationships to influence attention.
3. **Motivation and action.** Explore observing silently, asking a question or acting in the scene. Define how a silent turn ends and what a witness remembers. Keep proactive contact under its existing controls. Defer continuous simulation and new vision services until there is a measured need.

## Reproduce the baseline

Run in PowerShell from the repository root. Read the relevant installed Next.js guide before editing code as required by AGENTS.md.

~~~powershell
Set-Location 'F:\Cursor Projects\CharacterBinder Chat\CharacterBinderChat'
git status -sb
node --import ./tests/unit/loader.mjs --test tests/unit/groupSpeaker.test.mjs tests/unit/groups.test.mjs
~~~

At master revision 7d5fd31 the focused run passed all 7 tests. Setup used Node 25.5.0 and npm 11.1.0. Production build, lint and typecheck passed. Unit tests had 604 passes and two skips because python3 and the sibling fable_drawer2 reference were unavailable. All 28 API tests passed against a temporary database. The test server was stopped.

After changes run npm test, npm run lint and npm run typecheck. Use npm run dev for an interactive check. For API tests follow [testing locally](testing-locally.md) with a separate scratch database. Never run the write tests against the player's story database.
