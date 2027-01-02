# Characters and personas

## The Library

**Library** (top of the sidebar) is the one place for every card, in tabs: **Characters**, **Personas**,
**Lorebooks**, **Scenarios** and your saved **First messages**. Search, sort, filter by tag, or **Select** several to export or delete together.
Deleting warns you which chats use the card.

## Making a character

**Library → New character** opens the editor:

- **Name, description, personality, scenario** — who they are. The description is in every prompt.
- **First message** and **alternate greetings** — how a chat with them opens.
- **Example dialogue** — sample exchanges in their voice (`<START>`, then `{{char}}:` and `{{user}}:` lines).
- **Tags** — for filtering in the Library.
- **How images draw them** — tags, LoRA and reference pictures for image models (see [Images and video](Images-and-Video.md)).
- **Voice** — how they sound (see [Voice and the narrator](Voice-and-Narrator.md)).
- **Contact** — whether they may send photos and voice notes, text you first or call you (see
  [Texts, calls and pictures](Texts-Calls-and-Pictures.md)).

`{{char}}` and `{{user}}` in any field are replaced by the character's and your persona's names.

**Write with AI** at the top of the editor drafts a whole character from one sentence, and **Write** / **Improve**
on a text box does that box alone. Nothing is applied until you tick it. It runs on the memory model on your computer
unless you pick another.

The editor asks before throwing away unsaved changes.

### A portrait

Upload one in the editor, or press **Generate** next to it: ComfyUI draws a head-and-shoulders portrait from their
image tags (and their LoRA and likeness setting, if set). Don't like it? **Undo** brings the old one back, or Generate
again. Nothing is kept until you save. You can also make one in **Image Studio**: under a render, choose **Use for a
character → Set as portrait of…**, or **New character from this** to start a character from the picture.

## Importing cards

Drop a **PNG or JSON character card** anywhere in the window. FableChat reads SillyTavern (v1/v2), CharacterBinder,
JanitorAI, Agnai and Backyard cards, and a CharacterBinder **Archive All** `.zip`. A character's built-in lorebook comes
with it. Importing the same card twice is skipped.

**Quick Import** (in the Library) takes pasted text instead — headed sections, W++, JSON or plain paragraphs — and shows
how it would be sorted into fields before you apply it. **Sort with AI** handles plain prose and keeps your exact
words.

## Exporting

On a character's card: **PNG** (a Tavern card with the art embedded) or **JSON**, for SillyTavern, JanitorAI, Chub,
Agnai, Venus, Backyard, RisuAI or generic JSON; the export menu says which fields each site drops. **Export library**
saves everything as one `.zip` that imports back.

Their image look (tags, LoRAs, seed) travels inside the card, in a FableChat field other apps ignore. Their voice, contact settings
and reference pictures do not (a card to share, below, carries the reference pictures).

### A card to share

**Card** on a character makes a collectible card the size of a Magic card: 63 × 88 mm at 300 DPI (744 × 1039), marked
so it prints at true size. ComfyUI draws the face from what you choose:

- **Drawn with:** **MOSS-Image** letters the name (and a line about them) into the art exactly; **Your picture
  settings** uses their LoRA, reference pictures and likeness so it looks most like them, and the name is laid over the
  picture afterwards.
- **Art style** (painted fantasy, anime, cinematic photo, watercolour, comic ink, noir, neon sci-fi, art nouveau,
  storybook, or your own), **Border** (none, thin, filigree, holographic foil, art deco, sci-fi panel, vines, or your
  own), **Text on the card** (name, name and a line, or none), where the name goes, what is **behind them** and
  **anything else**.

**Generate art** draws it; press it again for another. The art is kept with the character, so the next export reuses
it; until there is some, their portrait is used. The two prompts behind it can be edited in **Settings → Prompts**.

**Download card** saves `Name.card.png`. Any SillyTavern-style app opens it as an ordinary character card. FableChat
also packs in their plain portrait (so importing gives back the picture, not the card face), their reference pictures,
and any saved first messages you tick; importing it brings those back.

## Personas: who you are

A persona is *you* in the story: your name and a description the characters know. Create one in
**Library → Personas** and choose **Use as me**, or switch at any time from the **You are** card at the top of the
inspector's **Character** tab. Personas are global, not per chat.

## Group chats

**Groups** (sidebar) puts several characters in one scene. Pick who replies next, or leave it to choose. Toggle who is
present: a character only remembers what happened while they were there.

Each character only knows what was said while they were there, or what they were told later. Switch to texts and the
Reply row becomes **Text**: pick one person, even someone who is away, and only they see it. **Everyone here** sends it
to the whole scene. To whisper to one person in the room, write `[whisper June: meet me outside]` in your line.

**Second reply** (in the Reply row) lets a second character answer when you speak to more than one of them; never
more than two. A member can answer with a model of their own ([Choosing a chat model](Chat-Models.md)), and with
voices set, the list icon under a reply plays the scene from there.
