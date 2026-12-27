# Cards and the CharacterBinder website

Checked 2026-12-26 by running FableChat's exports through the website's own reader (`src/lib/png-metadata/decoder.ts`, last pushed 2026-11-14). The website's upload is a mock-up so far: it reads and shows a card but saves nothing.

## Works

- PNG and JSON character cards are recognised as Tavern V2, and every field arrives unchanged.
- The card face with FableChat's bundle (portrait, reference pictures, first messages) is read as an ordinary card; the bundle is ignored.

## Fixed here

- The website decodes with `atob()` alone, so "Zoë" arrived as "ZoÃ«", and curly quotes, dashes and emoji were garbled the same way. PNG exports now write those characters as `\u` escapes (`asciiJson` in `lib/cards/png.ts`). Cards exported before this, and cards from other tools, still need the website's own fix.

## To do on the website

1. Decode the base64 to bytes, then `TextDecoder("utf-8")` (item 22 in its audit).
2. **Keep the uploaded PNG as it is.** Re-encoding or resizing it drops the card and FableChat's bundle; make thumbnails as copies.
3. Fill in tags from the card. The form starts with "cyberpunk, demi-human" for every upload.
4. Show what else the card has: alternate greetings, lorebook, creator, card version. They are in the stored JSON but not on the page, and not in the token count.
5. The short description is filled from the creator's notes, which can be long. `creator_notes` has no separate one-line field in V2.
6. Persona, lorebook and scenario cards are accepted as if they were characters. Their JSON says which they are (`spec`), except lorebooks, which have only entries.
