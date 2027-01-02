# Settings, data and backup

## Settings

**Settings** (sidebar) is split into tabs:

| Tab | What is in it |
|---|---|
| **Appearance** | Light, dark or match system; nine accent colours or your own; chat text size. |
| **Chat models** | Ollama, LM Studio and OpenRouter, and the picture reader ([Choosing a chat model](Chat-Models.md)). |
| **Memory** | How memory is written and retrieved ([How memory works](Memory.md)). |
| **Media** | Image, video and voice connections, voice setup, the narrator, Comic-it, saving media to a folder. |
| **Contact** | Texts, calls and photos: the master switch, quiet hours, limits, sounds ([Texts, calls and pictures](Texts-Calls-and-Pictures.md)). |
| **Game** | Dice, world events and the story narrator, each off until switched on ([Stories, sharing and game tools](Stories-and-Game.md)). |
| **Prompts** | The instructions FableChat sends behind the scenes, which you can edit and reset. |
| **Data & backup** | Backup, restore and export. |

## Your data

Everything is in one SQLite file, **`data/fablestore.db`**, saved a moment after every change. Clearing the browser
loses nothing. Open tabs pick up changes made elsewhere within a few seconds.

## Backing up

**Settings → Data & backup → Download full backup** saves one file with everything, memory included. It never contains
your API keys.

**Restore from a backup…** shows what a backup contains before it replaces anything, and keeps the database it
replaces.

The **JSON export** is a portable copy of your cards and chats **without memory** — handy for moving cards, but not a
backup.

**One chat** can be exported from its row in **Chats** or **Archive** (the download button). Choose:

- **Story in chapters**: the chat to read, under the scene titles memory wrote ([Stories, sharing and game tools](Stories-and-Game.md)).
- **Web page**: opens in any browser and prints to PDF; pictures, clips and voice notes are inside the page.
- **Markdown** or **Plain text**: for notes apps and editors.
- **SillyTavern chat** (.jsonl): imports into SillyTavern and apps that read its chat files (words only).
- **FableChat (full)** (.json): every message and field, optionally with the chat's memory (facts and Core Memory).

**Pictures** (and **Clips** and **Voice notes**, when the chat has any) are optional: untick them for the words only. The audio of replies read aloud is not exported. Apart from the web page, a chat with media comes as
a .zip holding the file and a media folder. An image card's picture is fetched from ComfyUI, so ComfyUI must be running
for it; anything that could not be fetched is left out and the dialog says how many.

API keys are encrypted with a key in `data/.fable-secret`. Do not share that file.

### Staying safe with files from other people

- **Only restore backups you made yourself.** A backup replaces your whole database. FableChat refuses files that are
  not its own backups and keeps your keys, folders and model addresses, but a backup is still the one file you should
  not take from a stranger.
- **Cards, archives, chats and story packages** from other people are safe to import: they are text and pictures, and
  nothing in them can run. A card's picture is kept only when it is inside the file; a card that merely links to a
  picture on a website is imported without one.

## How it looks

**Settings → Appearance**: light, dark or match the system, an accent colour, and **Chat text size** (the words of a
chat only). To put a picture behind one chat, open that chat's side panel, **Character** tab, **Background picture**.
Both are for your eyes only; no model is told about them.

## Using FableChat from another device

By default FableChat only answers on the computer it runs on. To use it from your phone or another computer on your
home network, set a password and start it listening on the network:

```bash
FABLE_PASSWORD=choose-one npx next start -H 0.0.0.0
```

Then open `http://<your computer's address>:3000` on the other device and sign in with that password. This is plain
HTTP: fine at home, not on an untrusted network (the password travels readable). Wrong passwords are answered slowly,
one at a time, so choose a long one and guessing gets nowhere. Put it behind HTTPS (a reverse proxy or Tailscale) before going
further.

## Optional environment variables

```env
FABLE_DB_PATH=/path/to/fablestore.db    # where the database lives (default data/fablestore.db)
FABLE_PASSWORD=choose-one               # needed to use FableChat from another device
FABLE_SECRET_KEY=<64 hex characters>    # keep the API-key encryption key off disk
```
