# FableChat

**A local-first AI roleplay studio.** FableChat is a Next.js app for long, persistent, character-driven stories with
local or cloud LLMs. A two-layer memory system keeps the model aware of everything that has happened, and a built-in
card library (what used to be the separate CharacterBinder tool) holds your characters, personas, lorebooks and
scenarios.

**Need help using it?** The [wiki](https://github.com/Fablestarexpanse/CharacterBinderChat/wiki) covers getting started, models, characters, memory, texts
and calls, images, voice and troubleshooting (the same pages are in
[`docs/wiki`](docs/wiki/Home.md)).

![FableChat: June, a night radio host, texting with Nora: photos both ways, one read by the picture reader, and a phone call](docs/screenshot.png)

---

## What makes it different

Most AI chat apps forget everything once the context window fills up. FableChat layers two memory systems over any
model, both scoped to a single chat:

- **Drawer 1 — Core Memory** (always in the prompt): the character's mood, their relationship with you, active
  commitments, internal thoughts and a running summary. Rewritten after every exchange.
- **Drawer 2 — a bi-temporal knowledge graph** (retrieved): facts, entities and relationship stats extracted from the
  conversation into SQLite. Facts carry story time and wall time, so a changed belief supersedes the old one instead
  of overwriting it, and you can ask what a character believed *before* something happened.

The result is characters that remember, change and stay consistent over hundreds of messages.

---

## Getting started

You need **[Node.js](https://nodejs.org) 22.18 or newer** (the LTS download is fine) and at least one model provider:
[Ollama](https://ollama.ai), [LM Studio](https://lmstudio.ai), or an [OpenRouter](https://openrouter.ai) API key.

Download or clone the repository. There are three scripts, each with a Windows (`.bat`, double-click it) and a
macOS / Linux (`.sh`, run it in a terminal) version:

| Script | When | What it does |
|---|---|---|
| **`install`** | Once, the first time (or to repair) | Installs the dependencies (about 300 MB) and builds the app |
| **`start`** | Every time you use it | Starts FableChat and opens [http://localhost:3000](http://localhost:3000). Installs nothing |
| **`update`** | To get a new version | `git pull`, then reinstalls only if the dependencies changed and rebuilds only if the code changed |

`start` refuses, saying to run `install`, until FableChat is installed, and says so when there is code that is not built
yet. Run it again while FableChat is running and it opens that copy instead of starting a second one. Keep its window
open while you use FableChat; Ctrl+C stops it. If port 3000 is busy it uses the next free one and says so. `install`
and `update` refuse while FableChat is running, because they rebuild what it is serving.

The first time it opens, you land in a **demo story** set in Port Ellery, a rainy harbour city: June, a night radio
host, has just taken your call on air (you are Nora, a photographer new in town), with Elias the baker one tap away, a
second persona (Theo, a night nurse), a lorebook for the city, a chat a few lines in, and a group chat with June and
Elias stranded at the bakery by the storm. There is also a saved first message and a preset to try. Everyone has a demo voice.
Pick a model in the chat header and reply to see memory form in the inspector. Edit or delete any of it; once deleted it stays deleted, and **Library → Add the
demo story** brings it back.

The first run downloads about 300 MB and takes a minute or two. If it fails mentioning `node-gyp`, the message says
which build tools to install.

Provider settings live in **Settings** inside the app; nothing needs a `.env`. For OpenRouter, paste your key in
Settings → Chat models (it is stored encrypted on the server, not in the browser). Your data is a SQLite database in
`data/`, created on first run. **Back it up** from Settings → Data & backup.

Developing on it instead:

```bash
git clone https://github.com/Fablestarexpanse/CharacterBinderChat.git
cd CharacterBinderChat
npm install
npm run dev
```

---

## Features

| Area | What it does |
|------|-------------|
| **Chat** | Streaming from Ollama, LM Studio or OpenRouter. Stop mid-reply, regenerate, retry after a failure; rename, delete, or clear (which also forgets what was remembered from those lines). |
| **World events** (optional) | Off until you turn it on in Settings → Game. `/event a storm rolls in for 6` starts something that lasts six of your lines; the app says when it is over, so the model neither forgets it nor keeps it going for ever. A list of your own can start by itself now and then. |
| **Bring chats and presets over** | Drop a SillyTavern chat (`.jsonl`) or preset (`.json`), or a chat exported from FableChat, anywhere in the window. The chat opens with a character already in your Library; **Read this chat into memory** in the side panel then gives it the memory it would have had if you had played it here. A preset brings the settings FableChat also has and lists the rest. |
| **Share a whole story** | **Save story package** in a chat's Export dialog writes one file with the characters, who you play, the lorebooks, the setting and the first line, and none of what was said. Dropped into another FableChat it adds what is missing and opens the chat ready to play; other apps still read the cards inside. Text and pictures only, never scripts. |
| **Read a chat as a story** | Export → **Story in chapters**: the lines under the scene titles memory already wrote, with a contents list, no times, pictures in place. A web page (print it for a PDF) or Markdown. Your words are kept as written; nothing is rewritten by a model. |
| **A model for each character** | In a group, a character can answer with a model of their own (side panel → Character → **Model in this chat**), so two of them do not sound alike. The others keep the chat's model. FableChat warns when a group uses two models on this computer, since they may not fit in memory together. |
| **Journals and set times** | A character can keep a journal in a chat (side panel → Memory → **Journal**): a few lines about each day you talked, from what was said, remembered like a scene and never rewritten. And a character you allow to contact you can write at times you set ("08:00: morning hello"), inside the same quiet hours and daily limits as everything else. Both are off until you switch them on. |
| **Your own look** | Light, dark or match the system, nine accent colours or your own, four sizes for chat text (Settings → Appearance), and a picture behind any one chat (side panel → Character → **Background picture**). |
| **Memory across chats** (by link) | Memory belongs to one chat. In the side panel's Memory tab you can tick other chats with the same character, and they then remember a little of those here, marked as another conversation. Nothing is copied; untick and it is gone. |
| **Narrator** (optional) | Off until you turn it on in Settings → Game. `/narrate` writes what happens next in the world, `/narrate the ferry arrives` says what; it can also tell a world event as it begins or speak by itself every so many lines. It is nobody in the story, reads only what was said aloud, and never writes for you. |
| **Start here** | A first-time guide that opens by itself once and stays in the sidebar: what to set up (chat model, memory model, who you are), whether each is ready on your computer, a button to the right place, and what every part of the app is for. |
| **Dice** (optional) | Off until you turn it on in Settings → Game. Write `[roll d20+3 vs 15]` in a line (or `/roll d20 …`) and the app rolls before it is sent: the line goes out as `[rolled d20+3 vs 15: 9 + 3 = 12, fails]`. The number is never the model's to choose; it only tells what happens. |
| **Library** | One screen for every card: characters, personas, lorebooks and scenarios in tabs, with search, sort, tag filter and multi-select. Export a selection or the whole library as one .zip that imports back; bulk delete warns which chats are affected. Editors ask before discarding unsaved changes. |
| **Card import & export** | Drop PNG or JSON cards (SillyTavern v1/v2, CharacterBinder, JanitorAI, Agnai, Backyard) or a CharacterBinder "Archive All" .zip anywhere in the window. Export any character as a Tavern PNG card (art embedded) or JSON for SillyTavern, JanitorAI, Chub, Agnai, Venus, Backyard, RisuAI or generic JSON, and see which fields that site will drop. Example dialogue, system prompt, post-history instructions, alternate greetings and creator notes round-trip; a character's lorebook travels inside its card. |
| **Cards to share** | **Card** on any character makes a collectible card the size of a Magic card (63 × 88 mm at 300 DPI, so it prints true). ComfyUI draws it from options you pick: MOSS-Image letters the name (and a line about them) into the art, or your own picture settings draw it most like them and the name is laid over. Choose the art style, border, text, name position and background, or write your own. The PNG holds the whole character (any SillyTavern-style reader opens it), and FableChat also carries the plain portrait, reference pictures and chosen first messages. |
| **Write with AI** | In the character editor: type an idea and a model drafts the whole character (description, personality, scenario, first message, example dialogue, tags), shown for you to tick before anything is applied. **Write** / **Improve** on each text box does one at a time. Runs on the memory model on this computer unless you pick another. |
| **Quick Import** | Paste any character text (headed sections, W++, JSON, plain paragraphs) and review how it is sorted into fields before applying. **Sort with AI** handles plain prose and keeps your exact words. |
| **Personas** | Who *you* are in the story. The active persona is in the prompt, labels your turns during extraction and names the `player` entity in the graph. |
| **Groups + witness memory** | Multi-character scenes. Pick who replies or let it choose; toggle who is present, and each character only knows what was said while they were there. Text one of them and the others never see it. |
| **Core Memory** | Mood (valence / arousal / dominance), relationship stats, commitments, emotional events, internal thoughts and a narrative summary. |
| **Knowledge graph** | Entities, facts with supersession and semantic de-duplication, relationship stats (affection / trust / desire / connection), commitments, episodic scene cards, reflections, running jokes and nicknames, and a story clock. Retrieval uses local Ollama embeddings when available and falls back to lexical ranking. |
| **Emotional dynamics** | Stats move non-linearly: headroom near the extremes, loss aversion on drops in trust and affection, blended mood, and post-rupture inertia, so a betrayal heals slowly and stays in the prompt. |
| **Lorebooks & scenarios** | Keyword-triggered world lore with priorities, always-on entries and a token budget. Scenarios are reusable scene setups with their own opening message. Either can have a 770 × 110 banner picture, shown behind its header and on its Library card. |
| **Inspector** | A side panel with Character · Core Mem · Memory (Relationships, Facts with history, Promises you can reopen or settle, Entities with duplicate merge) · Lore · Web (the story as a mind map) · Images. All six tabs are visible at once. Every reply has a 🧠 view of the memory that shaped it. |
| **Memory curation** | Edit a fact, **pin** it (always in the prompt) or **lock** it (extraction can't replace it). Editing locks automatically. |
| **Peek Prompt** | The eye icon shows exactly what the model receives: the last prompt sent, or a live preview built by the same code. |
| **Branching** | "Branch from here" on any message copies the chat up to that point together with the memory it had *then*. Branches from newer messages are exact; older ones are flagged approximate. |
| **Agents (MCP)** | Claude Code, Claude Desktop or any MCP client can create and edit cards, portraits included. Changes appear in open tabs within seconds, with **Undo**. |
| **Backup & restore** | One file holds everything, memory included. Restore shows what a file contains first and keeps the database it replaces. |
| **Image generation** | `/image <prompt>` renders through your local ComfyUI, proxied by the server. Bundled workflows include **Krea2 photo** and **MOSS photo**, which keep their own tuned sampling; import your own ComfyUI "Export (API)" files on the Workflows screen. |
| **Comic it** (opt-in) | Turns the story since the last page into a comic page: the local memory model writes up to six panels with speech balloons and narration, FableChat lays the page out, and MOSS-Image draws it with the lettering spelled exactly. A phone call is drawn as two places, one person to a panel. Each page carries on where the last ended, even after a branch or a deleted message. A page can be redone (new script) or re-drawn (same script); deleting the latest page lets that stretch be made again. Optional style LoRA, and a comic LoRA per character. |
| **Texts and calls** (opt-in) | Characters you allow can text you first, send photos, or **phone** you about what would not wait for a text. Texts read like a phone's (your bubbles green, theirs gray). An incoming call or text shows on its chat in Recent Chats (Answer / Decline right there, a red count for unread texts), with a ringtone and chime you can turn off. The call screen shows their lines as captions while you type back, and speaks them when the character has a voice. A character you allow can also send a **voice note** in their own voice. |
| **Pictures you send** | Attach, paste or drop a picture into a message. A **picture reader** (any model that can see images, on LM Studio, Ollama or OpenRouter) describes it once, so every chat model understands it and memory keeps it. |
| **Photos and clips** | A character's photo can become a ~5 s clip with sound through **MiniMax H3**: everyone in the scene (the character, your persona, others present) is given as a reference so faces hold. Cancel stops the ComfyUI job. Chat photos and clips can also be copied to a folder you choose. |
| **Model selector** | Every model each provider reports, plus any ID typed by hand (see [Choosing a model](#choosing-a-model)). Per-chat temperature, top-p and max tokens behind the gear icon. |
| **Appearance** | Slate greys, violet, Geist type. Light, dark or match system; nine accent colours or any custom one. Settings is split into tabs (Appearance, Chat models, Memory, Media, Contact, Game, Prompts, Data & backup). |
| **Phones and narrow windows** | Below 768 px the sidebar becomes a drawer and the inspector a sheet over the chat. |
| **Local access control** | Listens on `127.0.0.1` only. Other devices are refused unless you set `FABLE_PASSWORD`; cross-site writes are refused. |

<details>
<summary><strong>More screenshots</strong></summary>

**Library — every card in one place: characters, personas, lorebooks and scenarios**

![Library](docs/screenshot-library.png)

**A character calling — the phone rings on their chat in Recent Chats (Answer / Decline), not over the screen**

![Incoming call](docs/screenshot-call.png)

**A character's voice — a sample you have the right to use, or a demo voice, with Preview**

![Voice in the character editor](docs/screenshot-voice.png)

**Knowledge graph — facts the story has established, one pinned (always in the prompt) and one locked**

![Memory tab](docs/screenshot-memory.png)

**Core Memory — the always-in-context character state**

![Core Memory tab](docs/screenshot-core-memory.png)

**Peek Prompt — exactly what the model receives**

![Peek Prompt](docs/screenshot-peek.png)

**Dark mode with a custom accent, and the story web**

![Dark mode](docs/screenshot-dark.png)

**On a phone — chat, inspector sheet, menu drawer**

![Phone layout](docs/screenshot-phone.png)

**Settings — tabbed; Media holds the connections, voice and the narrator (a female and a male voice)**

![Settings](docs/screenshot-settings.png)

</details>

---

## Using it

### Personas

Create one in **Library → Personas**, then choose **Use as me**. Personas are global, not per chat.

### Choosing a model

The dropdown in the chat header lists what each connected provider reports; for OpenRouter that is the full catalogue.
Focus it and type (`deepseek`) to jump. For anything not listed, pick **＋ Custom model ID…** and enter it exactly as
the provider names it:

| Provider | ID format | Example |
|---|---|---|
| OpenRouter | `vendor/model` | `deepseek/deepseek-v3.2-exp` |
| Ollama | `name:tag` | `llama3.2:latest` |
| LM Studio | whatever `/v1/models` reports | `local-model` |

Replies crawling in LM Studio? It may have put most of the model in ordinary memory. In the model's load settings raise **GPU offload**, but leave a gigabyte or two of the graphics card free: the memory model works there after every reply. One 30B model on a 24 GB card wrote 3 tokens a second as LM Studio had loaded it, about 20 at 90%, and 4 at 100% as soon as the memory model joined in.

Custom IDs are remembered. OpenRouter slugs are listed at [openrouter.ai/models](https://openrouter.ai/models).

### Letting an AI agent build your characters

FableChat ships an [MCP](https://modelcontextprotocol.io) server, so an agent can take *"a stoic dwarven blacksmith with
a lorebook for his forge"* and write the cards itself:

```bash
claude mcp add fablechat -- node /absolute/path/to/CharacterBinderChat/mcp/server.mjs
```

FableChat must be running. Set `FABLE_URL` if it is not on `http://127.0.0.1:3000`, and `FABLE_PASSWORD` if you
started it with one. Every change an agent makes is announced in the open tab and can be undone, deletes included. If
you edit the same card at the same moment, the agent's version is kept and you are told.

### Texts, calls and pictures

Everything here is **off until you turn it on** in **Settings → Contact**, and each character has its own switches
(editor → Contact: *May send you photos*, *May send you voice notes*, *May contact you*, *May call you*).

- **Text** or **Call** a character from the right-hand panel. Calls show their lines as captions, and speak them in
  the character's voice once voice is set up (below).
- **Voice** (optional, Settings → Media → Voice): FableChat sets up and runs [VibeVoice](https://github.com/SanDiegoDude/VibeVoice)
  1.5B locally, downloading nothing until you press Set up (about 11 GB with the runtime; an NVIDIA GPU with 6–7 GB free
  is best). Give a character or persona a voice in their editor: upload a sample of a voice you have the right to use (tick
  the consent box; it is cleaned by vocal isolation once) or pick a demo voice, and Preview it. Then press Play on any
  reply to hear it in their voice, or turn on **Read replies aloud** in the chat header. Add a **Narrator** (Settings →
  Media: a female and a male narrator, and which one reads) and replies play like an audiobook: the narrator reads the
  story, each character speaks their own lines in quotes, in one clip. Phone calls are spoken too, a character you
  allow can send **voice notes**, and in a group the list icon under a reply plays the scene from there, each
  character in their own voice.
- **Write a text into the story.** `I text June "you still on air?"` is sent as a real text, just the quoted words, and
  the conversation carries on by text.
- **Texts in real time** (optional, Settings → Contact). A text sent hours or days after the last one is told to the
  character as that much later, with the day and time of day; FableChat reads the clock, no model guesses it.
- **Calls now and then.** A character allowed to call can also ring at random times, up to a pace you set (1 to 8 a
  day, at least 1 to 12 hours apart), as well as when the story calls for it.
- **Send a picture** with the paperclip in the message box (or paste / drop one). Set a **Picture reader** in
  **Settings → Chat models** first: a model that can see images, for example one in LM Studio with a vision projector
  (`mmproj`), an Ollama vision model such as `qwen2.5vl:7b`, or an OpenRouter model that accepts images. Without one
  the picture still sends and you can describe it yourself.
- **Clips** need ComfyUI with MiniMax H3 (Hugging Face `Comfy-Org/MiniMax-H3`):
  `minimax_h3_fl2va_pruned_int8_convrot` and `minimax_h3_ref2va_pruned_int8_convrot` (diffusion_models),
  `qwen3vl_32b_minimax_h3_nvfp4_awq` (text_encoders), `minimax_h3_video_vae_fp16` and `minimax_h3_audio_vae_fp32`
  (vae), and the turbo LoRAs `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16` and
  `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16` (loras, in a `MiniMax H3` subfolder). If one is missing, the app
  names it. **Settings → Media → Test** on a video connection makes a real 2-second clip.

### Using it from another device

By default anything addressed to a hostname other than localhost is refused. To use FableChat from your phone or
another computer, set a password and bind the network interface yourself:

```bash
FABLE_PASSWORD=choose-one npx next start -H 0.0.0.0
```

That is HTTP Basic auth over plain HTTP: fine on a home network, not on an untrusted one. Put it behind HTTPS (a
reverse proxy or Tailscale) before exposing it further.

### Your data

Chats and cards are saved to SQLite a moment after every change, so clearing browser storage loses nothing, and open
tabs pick up changes made elsewhere within a few seconds. **Settings → Data & backup** is the real backup: it
includes what the characters remember and never includes your API keys. The JSON export under *Your Data* is a
portable copy of cards and chats **without** memory, so it is not a backup.

API keys are encrypted with a key in `data/.fable-secret`. Keep that file out of copies you share, or set
`FABLE_SECRET_KEY` instead.

Optional environment variables:

```env
FABLE_DB_PATH=/path/to/fablestore.db    # database location (default: data/fablestore.db)
FABLE_PASSWORD=choose-one               # required to use FableChat from another device
FABLE_SECRET_KEY=<64 hex characters>    # keep the API-key encryption key off disk
```

---

## How the memory system works

```
User sends message
       │
       ▼
 assemblePrompt()           ← character + persona + core memory + retrieved facts + lore,
       │                      history trimmed to the model's context window
       ▼
 provider.streamChat()      ← Ollama / LM Studio / OpenRouter, from the browser (abortable)
       │
       ▼
 [after the reply completes, in parallel]
  ├── /api/drawer/extract            ← Drawer 2: entities, facts, stats → SQLite,
  │                                    then stats synced into Core Memory
  └── /api/chat/core-memory/refresh  ← Drawer 1: mood, thoughts, narrative rewritten
```

Extraction failures are surfaced, not swallowed: unparseable model output returns `502`, and the Memory tab shows what
went wrong.

---

## Status and roadmap

Everything above works end to end. Each character's image look (tags, avoid, LoRA, seed) is applied to their pictures.

The engine work is logged, with every measurement, in [`docs/cognition-plan.md`](docs/cognition-plan.md), and the
whole engine is drawn in [`docs/engine-map.html`](docs/engine-map.html). Plans for what other roleplay apps have and
FableChat did not have, and what came of each, are in
[`docs/plan-missing-features.md`](docs/plan-missing-features.md). The older list is
[`docs/plan-2026-11.md`](docs/plan-2026-11.md). Next up:

- [ ] Story recall: old lines shown to the model again word for word once they have left its view. Built and measured
      (45 of 52 lost details reach the model, against 28), switched off until ordinary play with it has been checked
- [ ] Passing states that end (a storm, a mood, what somebody is wearing)
- [x] A narrator who moves the scene along (optional)
- [x] World events that start and end (optional)
- [x] Dice rolled by the app, narrated by the model
- [x] Clear chat also forgets what was remembered from it
- [x] A yardstick for long stories: four 60-exchange test stories that say how far each old detail gets (stored, in
      the prompt, answered)

- [ ] Browser smoke tests in CI
- [ ] Sync engine ordering rules under unit test
- [ ] Persona, scenario and lorebook fields on a par with characters
- [ ] Agent activity view and memory tools over MCP
- [ ] Context-budget breakdown per prompt section
- [x] Graphics memory in the sidebar (read from ComfyUI), with a warning when the card is nearly full
- [x] Comic it: comic pages from the story, with style and character LoRAs
- [x] Shareable character cards drawn by ComfyUI, at Magic card size, with the whole character inside
- [x] Export a chat: a story in chapters, web page, Markdown, text, SillyTavern or FableChat file, with or without pictures, clips and voice notes
- [x] Characters who text and call you, with photos and video clips that look like them (opt-in)
- [x] Voices for characters and personas (local VibeVoice), Play and Read replies aloud, and a narrator
- [x] Spoken phone calls, voice notes from characters, and group scenes played through in each character's voice
- [x] Memory and image prompts on a free local model (Ollama, or a built-in llama.cpp model FableChat downloads and runs)
- [x] Start a chat by choosing persona, scenario, lorebooks and first message; saved first messages; archive and delete chats
- [x] Separate install, update and start scripts (start never installs)
- [ ] Your own voice notes by microphone, characters reaching out while FableChat is closed, and the rest of [`docs/plan-contact-media.md`](docs/plan-contact-media.md)

---

## Development

**Stack:** Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS 4, Zustand, and `better-sqlite3` running inside
the Next server process.

```bash
npm run dev        # dev server with hot reload
npm run build      # production build
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm test           # ~920 unit tests (node --test, no server, no API key)
npm run audit:prod # high/critical advisories in what ships
npm run eval:gate  # offline check of the extraction gate against recorded soaks
```

CI (`.github/workflows/ci.yml`) runs all of those except `eval:gate` on every push, plus the API suite against a dev
server on a scratch database. To run the API suite yourself:

```bash
FABLE_TEST_URL=http://localhost:3001 npm run test:api
```

It covers route contracts, bi-temporal invariants, backup and the MCP server end to end. It writes only under per-run
ids and cleans up after itself, but it does write, so point the server at a scratch `FABLE_DB_PATH` if that matters.

One suite stays manual because it calls a paid model and takes minutes:

```bash
npm run eval
```

`npm test` loads the app's own `.ts` files through Node's type stripping (hence Node 22.18+), with no build step or
test bundle, so nothing can pass there while the app fails. `tests/unit/loader.mjs` teaches Node the `@/` alias and
extensionless imports. There are no browser tests in CI yet; UI and sync changes are verified in a browser by hand.

The Python reference implementation of Drawer 2, whose 77-test suite documents the intended bi-temporal semantics,
lives in `../fable_drawer2/`. `tests/unit/schema.test.mjs` and `tests/api/bitemporal.test.mjs` hold the TypeScript
port to it. Conventions for working on the code are in [`AGENTS.md`](AGENTS.md). What still needs a real GPU, model or phone to confirm is listed in
[`docs/testing-locally.md`](docs/testing-locally.md).

### Project layout

```
CharacterBinderChat/
├── install, start, update  # .bat and .sh launchers (scripts/install.mjs, start.mjs, update.mjs)
├── app/api/
│   ├── chat/core-memory/   # Drawer 1: read, patch, LLM refresh
│   ├── drawer/             # Drawer 2: entities, facts, stats, extract, branch, transfer
│   ├── state/              # app state: GET / PUT / PATCH and /changes (revisions)
│   ├── cards/              # card API for outside writers (agents): create, edit, delete, undo, avatar
│   ├── assets/             # content-addressed images
│   ├── backup/             # full backup and two-step restore
│   ├── secrets/            # encrypted API keys
│   └── comfyui/, image/, ollama/, workflows/   # provider proxies and image workflows
├── components/
│   ├── sections/           # one screen per sidebar entry (LibraryView, ChatsView, …)
│   ├── chat/               # header, composer, messages, Peek Prompt
│   ├── inspector/          # the side panel: memory views, story web
│   ├── characters/         # character and persona editors, chat start
│   ├── sidebar/            # sidebar, narrow-screen drawer, system status
│   └── ui/                 # hand-rolled primitives (dialog is the one Radix wrapper)
├── lib/
│   ├── cards/              # PNG codec, Tavern V2, platforms, converters, validator, zip read/write, archives
│   ├── chat/               # generation, prompt assembly, lorebook, references, branch (client-safe)
│   ├── db/                 # FableStore (SQLite), schema, revisions, assets, backup, branch
│   ├── import/             # card files and archives → the store
│   ├── server/             # extraction, retrieval, core memory, card service, secrets (server-only)
│   ├── sync/               # sync engine, diff, merge policy, lifecycle
│   ├── providers/          # Ollama, LM Studio, OpenRouter, ComfyUI
│   ├── llm/                # shared transport, JSON parsing, embeddings
│   ├── store/              # Zustand stores
│   └── security/           # local access rules (used by proxy.ts)
├── mcp/                    # MCP server for agents (a thin client of /api/cards)
├── proxy.ts                # access control for every request
└── data/fablestore.db      # your database (created on first run)
```

---

## License

MIT. Code ported from CharacterBinder is MIT too; its notice is in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
