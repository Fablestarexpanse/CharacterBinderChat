# Plans for what FableChat is missing

Written 1 Jan 2027 at Ronan's request, after reading a r/SillyTavernAI thread ("What alternatives to ST are people using") and listing what people there ask for against what the app does. These are plans only: nothing here is built, and each needs Ronan's yes before it starts. Sizes are rough: small is about a day, medium a few days, large a week or more.

Two rules hold for all of them (Ronan, Dec 2026): work on the engine (what is stored, found and shown), not one model's quirks, and measure a change on a written test before it is turned on.

## Suggested order

| # | Item | Size | Why here |
|---|---|---|---|
| 1 | Bring chats and presets over from other apps | small to medium | The thread's clearest reason people switch or stay; no engine risk |
| 2 | Memory across chats with one character | medium | Most asked-for memory feature we lack; builds on the transfer that exists |
| 3 | Story package: share a whole experience | medium | The top comment; mostly packaging what we already store |
| 4 | Story as chapters | small | An export of what the engine already writes |
| 5 | A model for each character | small | Contained change; useful for groups |
| 6 | Journals and set wake-up times | medium | Extends reaching-out; needs its own test for drift |
| 7 | Game master, world events, dice | large | The biggest new system; should wait for story recall and expiry to settle |
| 8 | Themes, styling, extensions, scripts | small now, large later | Colours exist; extensions are a commitment, not a feature |

Story recall's overnight check and the expiry trial stay ahead of all of these.

## 1. Bring chats and presets over from other apps

**What people want.** Move in within the hour: characters, lorebooks, chats, presets. One commenter switched apps the same day because that worked.

**What exists.** Cards, lorebooks and archives import (`lib/import/`, `lib/cards/`). Chats only go out (`lib/chat/chatExport.ts` writes SillyTavern's `.jsonl`). Presets are not read.

**Plan.**
1. Read a SillyTavern chat file (`.jsonl`) into a new chat: speaker, text, time, alternate replies dropped except the chosen one. Match the character by name to one already in the Library, else ask.
2. Read our own `fablechat-chat` export back in, with its memory when it has one.
3. Read a SillyTavern preset for the settings we also have (temperature, limits, the main instructions). Anything we have no place for is listed to the user as left out, never silently dropped.
4. After a chat is imported, offer **Read this chat into memory**: the existing settle queue, run over the old lines in batches, with a progress bar and a stop button. Without it an imported chat has no memory at all.

**Status, 1 Jan 2027: built**, all four steps, with these limits: a SillyTavern group chat is refused; our own export comes back as text only (no pictures, and its memory is rebuilt by reading, not restored); a chat whose character is not in the Library is refused with what to do, not asked about. Results in the last entry of `cognition-plan.md`.

**Test.** Export one of our chats to `.jsonl`, import it, compare line by line. A real SillyTavern chat file and preset written by hand as fixtures. For step 4, count facts against the same story played live.

**Risks.** Files from outside are untrusted: keep the size and count caps the archive importer has. Reading a 4,000-message chat into memory takes hours on the small model, so it must be resumable.

## 2. Memory across chats with one character

**What people want.** "Long-term cross-chat memory", and a group chat and a one-on-one with the same character that know about each other.

**What exists.** Memory belongs to a chat on purpose. `/api/drawer/transfer` copies one chat's whole memory into a new one, once, at the start.

**Plan.** Keep chats separate by default and add a **link**, chosen by the user:
1. A chat can name other chats with the same character as linked ("the group thread", "last month's story").
2. Linked chats are read, never written: at prompt time the character gets a short block, "From your other conversations", built from the linked chat's scene summaries and lasting facts, ranked like the chat's own but with fewer places.
3. Nothing is copied, so undo, branches and Clear chat in either chat stay correct, and unlinking removes it at once.
4. Group rule holds: from a linked group chat a character only gets what they were there for (`known_to`).

**Test.** A two-chat version of the far-recall stories: facts planted in chat A, questions asked in chat B, with and without the link. Also check nothing from B leaks back into A.

**Risks.** Two stories that contradict each other (a character dead in one). The block must say these are other conversations, and the user picks what is linked; it is never automatic.

**Status, 1 Jan 2027: built**, by hand per chat (the inspector's Memory tab, "Other conversations"), not one switch per character: two stories can contradict each other, so the person picks. Results in the last entry of `cognition-plan.md`. Ronan can still ask for the per-character switch.

## 3. Story package: share a whole experience

**Status: built 1 Jan 2027** (`lib/cards/story.ts`, `lib/import/story.ts`; log in `cognition-plan.md`). Import starts the chat at once, it does not stop to offer Start. Pictures beyond the cards' own and saved first messages are not in the package yet.

**What people want.** The top comment: cards are a tenth of it. People want to hand over several characters, the world, opening messages, pictures and rules as one thing that opens without instructions.

**What exists.** A card carries its portrait, reference pictures and chosen first messages. An archive carries the Library. Scenarios, lorebooks, personas and openers are all stored rows.

**Plan.**
1. A **story** is a list: the cast, a persona to play (optional), the lorebooks, the scenario, the opening message, and the chat settings that matter (group or not, who speaks second).
2. **Export story** writes one file: the archive layout we already read, plus a small `story.json` naming the pieces. So an old FableChat still imports the cards, and other apps still read the cards inside.
3. **Import story** adds what is missing (same rules as the demo story: never changes a row you have) and offers **Start** straight away.
4. The demo story becomes the first package, which also tests the format.

**Test.** Export the demo, wipe a throwaway database, import, start: same cast, lore, opener. Import twice: nothing doubled.

**Risks.** Untrusted files, as in item 1. No scripts in a package, ever: it carries text and pictures only, which also answers the thread's "feels like sending a virus".

## 4. Story as chapters

**Status: built 1 Jan 2027** (`lib/chat/chapters.ts`, the Story format in `lib/chat/chatExport.ts`; log in `cognition-plan.md`). The prose rewrite is not built and stays "only if wanted".

**What people want.** The chat kept as a readable story in chapters.

**What exists.** A scene summary every eighth exchange, each with a title. Chat export to HTML, Markdown and text. Comic pages.

**Plan.** A new export format, **Story**: the chat's lines grouped under the scene titles memory already wrote, as HTML or Markdown, pictures in place. No model call. A later step, only if wanted, is a rewrite of each chapter as prose on the writer model, which is a different and riskier thing.

**Test.** Unit test on the grouping; open the file for the demo chat.

**Risks.** Scene titles come from a small model and can be dull. They are editable in the inspector already.

## 5. A model for each character

**Status: built 1 Jan 2027** (`lib/chat/speakerModel.ts`; log in `cognition-plan.md`). The choice is kept on the chat per member, not on the character, and is made in the inspector's Character tab, not Settings.

**What people want.** Characters in a group on different models, so they do not sound alike.

**What exists.** One provider and model per chat (`chat.providerId`, `chat.modelId`).

**Plan.** An optional model on the character. `assemblePrompt` already builds per speaker; it would take the speaker's model when set, else the chat's. The window size and token budget already follow the model. Settings shows which model each member uses.

**Test.** `rp-soak.mjs` on the group story with two models loaded; confirm each request goes to the right one.

**Risks.** Two local models rarely fit one graphics card, and LM Studio unloads one to load another (seen in December). So this mostly helps with a cloud model, and the setting must warn when both are local.

## 6. Journals and set wake-up times

**Status: built 1 Jan 2027** (`lib/chat/journal.ts`, `decideWakeUp` in `lib/outreach/rules.ts`; log in `cognition-plan.md`). The journal switch is per character per chat, in the inspector. About one event in ten of an entry is wrong on the 4B model; a set-time text was then watched going out through the real tick (`set-time.mjs`, same day).

**What people want.** Characters with their own lives: they wake at set times, write a journal, and the journal can be found later.

**What exists.** Reaching out by rules (`lib/outreach/`), texts and calls, quiet hours, daily limits. Inner state that only grows by what is new.

**Plan.**
1. **Wake-up times**: a per-character list of times with a short instruction ("morning hello", "ask about the interview"). It goes through the same rules as reaching out, so the limits and Do not disturb still apply.
2. **Journal**: once a day of play at most, the character writes a few lines about that day from their own memory. Stored as its own kind of memory card, shown in the inspector, and offered to the prompt like a scene summary.
3. The journal is written from what was said, with the same rule as inner state: it adds, it does not rewrite its own last entry.

**Test.** `inner-state.mjs` style: 40 exchanges, check the journal does not drift from the card or invent events. Rules tests for wake-ups (pure functions, as now).

**Risks.** A journal is a model writing about itself, which is how "a mechanic became a mystic" before. Off by default, per character.

## 7. Game master, world events, dice

**What people want.** A narrator who drives the world, events that happen on their own and then end, dice and rules that the model narrates but does not decide.

**What exists.** Nothing of this kind. Group speaker choice is rules, not a model, and that principle should carry over.

**Status, 1 Jan 2027.** Piece 1 is built (`lib/chat/dice.ts`, results in `cognition-plan.md`, last entry). Piece 2 (world events that start and end) is built too, the same day, without waiting for the expiry trial: the event lives in the chat lines, not in memory. What memory keeps of an ended event ("it is raining") is still the expiry trial's question. Piece 3 (narrator) is built too, the same day, speaking when asked, on an event you start, or every so many lines. All three pieces are done; what is left is in the last entries of `cognition-plan.md`.

**Ruling, Ronan, 1 Jan 2027.** All of this is optional and configurable: each piece gets its own switch in Settings, Game, off by default (dice already has).

**Plan.** Three pieces, each useful alone, in this order:
1. **Dice and checks in code.** The user (or a rule) asks for a roll; code rolls, and the result goes into the notes as a fact the model must narrate. The model never picks the number. Small.
2. **World events with an end.** A list per scenario of things that can happen ("storm", "market day"), each with how long it lasts. Code starts one by chance or schedule, tells every character present, and when it ends says so once ("the storm has passed"). This needs the expiry work from the engine shortlist, so it comes after that trial.
3. **A narrator character.** A cast member with no body who speaks when a scene needs moving: after N quiet exchanges, when an event starts, or when asked. It reads the room through the same witness rules. Medium to large.

**Test.** Dice: unit tests. Events: a scripted story where a storm starts and ends, then questions ("is it still raining?") in the far-recall style. Narrator: `who-speaks.mjs` with the narrator in the cast, and `rp-soak.mjs` twice for loops.

**Risks.** A narrator that talks over the story. Start with it speaking only when asked or on an event.

## 8. Themes, styling, extensions, scripts

**Status: part 1 built 1 Jan 2027** (chat text size, a background picture per chat; log in `cognition-plan.md`). No new built-in themes: light, dark and nine accents plus a custom colour were there already. Part 2 (extensions, scripts) stays not planned.

**What people want.** Themes and custom CSS; SillyTavern's extensions and scripts.

**What exists.** Colour themes (`lib/theme`). Every background prompt is editable. Outside agents can edit cards through the MCP tools.

**Plan.** In two parts, and only the first is recommended now:
1. **More of what we have**: a few more built-in themes, chat background picture per chat, font size. Small.
2. **Extensions and scripts**: not planned. They mean running other people's code in the app, a public interface that can never change again, and a safety review for each. The thread itself shows the cost: people dread updating because their extensions break. If asked for later, the safer shape is "recipes": text-only rules (find and replace on display, extra prompt blocks), no code.

## Not in this document

The partly-done items from the same list (tracker panel, relationships in words for the user, a chat-only mode, an in-app helper, a phone app) are not planned here. Say if any should be.
