// ─── Story packages ──────────────────────────────────────────────────────────
// A whole story to hand to somebody: the cast, who you play, the world, the setting
// and the opening, as ONE file that opens ready to play. It is an ordinary Library
// archive (lib/cards/archive.ts: cards/ + manifest.json, so an older FableChat or
// another app still reads the cards in it) plus a small story.json naming the pieces.
// A package holds text and pictures only: never a script, never a setting that runs
// anything. Pure: the store writes are in lib/import/story.ts.

import type { Character, Chat, Lorebook, Persona } from "@/lib/types";

export const STORY_FILE = "story.json";

export interface StoryManifest {
  format: "fablechat-story";
  version: 1;
  name: string;
  /** Characters by name, first is the lead. Two or more makes a group chat. */
  cast: string[];
  /** Who you play, when the story comes with somebody */
  persona?: string;
  /** Lorebooks the chat reads, by name. Empty: the Library's usual rule (all of them). */
  lorebooks: string[];
  /** The setting, as the chat had it */
  scenario?: string;
  /** The first line, and which of the cast says it */
  opening?: { by: string; text: string };
  /** Group chats: a second character may answer a line said to both */
  secondReply?: boolean;
}

type Obj = Record<string, unknown>;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const names = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, 200)).filter(Boolean))].slice(0, max) : []);

/** story.json from outside, checked: sizes capped, unknown keys dropped. null when it is not one. */
export function cleanStory(json: unknown): StoryManifest | null {
  const o = (json && typeof json === "object" && !Array.isArray(json) ? json : {}) as Obj;
  const cast = names(o.cast, 12);
  if (o.format !== "fablechat-story" || !cast.length) return null;
  const open = (o.opening && typeof o.opening === "object" ? o.opening : {}) as Obj;
  const opening = { by: str(open.by, 200), text: str(open.text, 20_000) };
  const persona = str(o.persona, 200), scenario = str(o.scenario, 20_000);
  return {
    format: "fablechat-story", version: 1, name: str(o.name, 120) || cast.join(" & "), cast, lorebooks: names(o.lorebooks, 20),
    ...(persona ? { persona } : {}), ...(scenario ? { scenario } : {}),
    ...(opening.text && cast.includes(opening.by) ? { opening } : {}),
    ...(o.secondReply === true && cast.length > 1 ? { secondReply: true } : {}),
  };
}

export interface StoryParts { manifest: StoryManifest; characters: Character[]; persona?: Persona; lorebooks: Lorebook[] }

/** The package a chat makes: its cast, the persona playing, the lorebooks it names, its setting and first line. */
export function storyFromChat(chat: Chat, library: { characters: Character[]; personas: Persona[]; lorebooks: Lorebook[]; activePersonaId: string | null }): StoryParts | { error: string } {
  const ids = chat.memberIds?.length ? chat.memberIds : chat.characterId ? [chat.characterId] : [];
  const characters = ids.map((id) => library.characters.find((c) => c.id === id)).filter((c): c is Character => !!c);
  if (!characters.length || characters.length !== ids.length) return { error: "a character of this chat is no longer in the Library." };
  if (new Set(characters.map((c) => c.name.trim().toLowerCase())).size !== characters.length) return { error: "two of its characters have the same name, and a story names its cast by name." };
  const persona = library.personas.find((p) => p.id === library.activePersonaId);
  const lorebooks = (chat.lorebookIds ?? []).map((id) => library.lorebooks.find((b) => b.id === id)).filter((b): b is Lorebook => !!b);
  const first = chat.messages[0];
  const by = first?.role === "assistant" && !first.error && !first.imageJobId ? characters.find((c) => c.id === (first.characterId ?? chat.characterId)) : undefined;
  const manifest = cleanStory({
    format: "fablechat-story", name: chat.name, cast: characters.map((c) => c.name), persona: persona?.name, lorebooks: lorebooks.map((b) => b.name),
    scenario: chat.scenarioText, opening: by ? { by: by.name, text: first.content } : undefined, secondReply: chat.chimeIn,
  });
  return manifest ? { manifest, characters, ...(persona ? { persona } : {}), lorebooks } : { error: "there is nothing to package." };
}

interface Named { id: string; name: string }
const one = <T extends Named>(name: string, list: T[]) => { const same = list.filter((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase()); return same.length === 1 ? same[0] : undefined; };

export interface ResolvedStory { castIds: string[]; personaId?: string; lorebookIds: string[]; missing: string[] }

/** The story's pieces as they are in this Library. A name nobody, or more than one, has goes in `missing`. */
export function resolveStory(m: StoryManifest, library: { characters: Named[]; personas: Named[]; lorebooks: Named[] }): ResolvedStory {
  const missing: string[] = [], find = <T extends Named>(n: string, list: T[]) => { const x = one(n, list); if (!x) missing.push(n); return x?.id; };
  const castIds = m.cast.map((n) => find(n, library.characters)).filter((x): x is string => !!x);
  const lorebookIds = m.lorebooks.map((n) => find(n, library.lorebooks)).filter((x): x is string => !!x);
  const personaId = m.persona ? one(m.persona, library.personas)?.id : undefined;   // playing as yourself is fine
  return { castIds, ...(personaId ? { personaId } : {}), lorebookIds, missing };
}
