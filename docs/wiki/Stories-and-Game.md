# Stories, sharing and game tools

Ways to move a story around, read it back, and (if you like) play it as a game. Everything on this page is optional;
the game tools are off until you switch them on.

## Read a chat back as a story

On a chat's row in **Chats**, press **Export** and pick **Story in chapters**. You get the chat's own lines, grouped
under the scene titles memory wrote as you played, with no times or buttons. It is a web page by default (open it in any
browser, print it to make a PDF); tick **As Markdown, not a web page** for a text file.

No model rewrites anything: the words are exactly what was said. A chat with no scenes yet comes out as one piece, and
the dialog says so.

The other formats in the same dialog: **Web page**, **Markdown**, **Plain text**, **SillyTavern chat** and
**FableChat (full)**.

## Share a story for someone else to play

In the same Export dialog, **Share as a story → Save story package** makes one file with everything needed to start
the story: the characters, who you play, the lorebooks the chat uses, the setting and the opening line. It carries
none of what was said after the opening.

The other person drops the file on their FableChat window. Their library gets the cards (nothing they already have is
changed) and a chat opens, ready to play. Dropping the same file again opens that chat instead of making a second one,
as long as they have not written in it.

## Bring chats and presets from other apps

Drop the file anywhere on the window:

- **A SillyTavern chat** (`.jsonl`): imported as a chat with the character of the same name. That character must be in
  your Library first, and only one may have that name.
- **A FableChat chat** (the **FableChat (full)** export): the same, including group chats.
- **A SillyTavern preset**: its sampler settings, main prompt and prefill become a preset. The message tells you what
  it could not carry over.

An imported chat has its words but no memory yet. Open the side panel's **Memory** tab and press **Read this chat into
memory**: FableChat reads it line by line, the same way it would have during play. You can stop and carry on later.

## Dice

**Settings → Game → Roll dice in my lines.** Then write a roll in your line:

- `I go for the lock. [roll d20+3 vs 15]`
- `[roll 2d6+1]`, or a plain `[roll]` (the die it uses is set on the same card)
- or start the line with `/roll d20`

FableChat rolls and writes the result into your line before it is sent, for example
`[rolled d20+3 vs 15: 9 + 3 = 12, fails]`. The model never picks the number; it only tells what happens. Larger models
follow the result well; very small ones often ignore it.

## World events

**Settings → Game → World events.** Things that happen around the story and then stop: a storm, a market day, a power
cut.

- `/event a storm rolls in for 6` starts one that lasts six of your lines.
- Leave out `for 6` and end it yourself with `/event end`.
- You can also list things that may start by themselves every so often.

FableChat starts and ends them, and tells the characters both, so a storm is neither forgotten nor kept going for ever.

## The story narrator

**Settings → Game → Narrator.** A voice that is nobody in the story and writes what happens in the world, so something
new can arrive without a character having to bring it.

- `/narrate` and it writes what happens next; `/narrate the ferry arrives` to say what.
- It can describe a world event as it begins, and speak by itself after a number of your lines (0 means only when
  asked).

It reads only what was said aloud in the scene (never texts, calls or whispers), has no memory of its own, and never
writes for you. This is separate from the narrator *voice* on the [Voice](Voice-and-Narrator.md) page, which reads
replies aloud.
