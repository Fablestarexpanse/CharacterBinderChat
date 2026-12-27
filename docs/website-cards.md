# Cards and the CharacterBinder website

Checked 2026-12-26 by running FableChat's exports through the website's own reader (`src/lib/png-metadata/decoder.ts`, last pushed 2026-11-14). The website's upload is a mock-up so far: it reads and shows a card but saves nothing.

## Works

- PNG and JSON character cards are recognised as Tavern V2, and every field arrives unchanged.
- The card face with FableChat's bundle (portrait, reference pictures, first messages) is read as an ordinary card; the bundle is ignored.

## Fixed here

- The website decodes with `atob()` alone, so "Zoë" arrived as "ZoÃ«", and curly quotes, dashes and emoji were garbled the same way. PNG exports now write those characters as `\u` escapes (`asciiJson` in `lib/cards/png.ts`). Cards exported before this, and cards from other tools, need the website's own fix (below).

## Fixed on the website

On its `card-reading` branch (`0d651ac`), 2026-12-26, not merged or pushed yet. Checked in its upload page with a card exported before the fix above and with a persona card.

- UTF-8 is decoded, with a fallback for old single-byte cards; compressed text chunks and v3 cards are read.
- Tags are filled in from the card; alternate greetings, lorebook, creator and version are shown.
- Persona, scenario and lorebook cards are refused by name.

## To do on the website

1. **Keep the uploaded PNG as it is** once uploads are saved. Re-encoding or resizing it drops the card and FableChat's bundle; make thumbnails as copies.
2. The short description is filled from the creator's notes, which can be long. V2 has no separate one-line field.
3. The token count leaves out alternate greetings and the lorebook.
