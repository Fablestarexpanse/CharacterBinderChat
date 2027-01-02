// ─── Card application ─────────────────────────────────────────────────────────
// Takes dropped/picked files, decodes them (PNG chunk or JSON), and lands each
// in the right place in the store: characters open the editor for review,
// lorebooks/personas/scenarios import directly. Shared by the window drop
// overlay and the Characters section's file picker.

import { useFableStore } from "@/lib/store";
import {
  decodePngPayload,
  convertPayload,
  isPng,
  type ImportedCard,
} from "./cardFile";
import { imageToAvatar } from "@/lib/chat/assets";
import { useUiStore } from "@/lib/store/ui";
import { importBook, linkOrImportBook } from "./storeWrites";
import { importArchive } from "./archive";
import { CHAT_CAPS, byName, chatFromFable, chatFromSillyTavern, isFableChat, isSillyTavernChat, isSillyTavernPreset, parseSillyTavernChat, presetFromSillyTavern } from "./chatFile";
import { defaultModelFor } from "@/lib/store/slices/chats";
import type { Chat } from "@/lib/types";
import { isZip } from "@/lib/cards/zip";
import { isBlankArt, readTextChunk } from "@/lib/cards/png";
import { BUNDLE_KEY, base64ToBytes, cleanBundle, type BundleImage, type CardBundle } from "@/lib/cards/bundle";

export interface ImportResult {
  file: string;
  ok: boolean;
  message: string;
  /** The message is a summary worth showing even on success: a whole collection, a chat, a preset */
  archive?: boolean;
}

/** The largest file the window-wide import reads */
export const MAX_IMPORT_BYTES = 512 * 1024 * 1024;

export async function importCardFiles(files: File[]): Promise<ImportResult[]> {
  const results: ImportResult[] = [];
  let characterOpened = false;

  for (const file of files) {
    try {
      // No card, chat or archive is near this size; past it the browser would only run out of memory reading it
      if (file.size > MAX_IMPORT_BYTES) {
        results.push({ file: file.name, ok: false, message: `too large to import (${Math.round(file.size / 1e6)} MB; the limit is ${MAX_IMPORT_BYTES / (1024 * 1024)} MB).` });
        continue;
      }
      // A CharacterBinder archive is a whole collection, not a card
      if (/\.zip$/i.test(file.name) || isZip(new Uint8Array(await file.slice(0, 4).arrayBuffer()))) {
        results.push(await importArchive(file));
        continue;
      }
      // A chat or a preset from another app (lib/import/chatFile.ts)
      const other = await importChatOrPreset(file);
      if (other) { results.push(other); continue; }
      const card = await decodeFile(file);
      if (!card) {
        results.push({ file: file.name, ok: false, message: "not a PNG card, JSON file or CharacterBinder archive (.zip)." });
        continue;
      }
      results.push(await applyCard(card, file, characterOpened));
      if (card.kind === "character" && !characterOpened) characterOpened = true;
    } catch (err) {
      results.push({
        file: file.name,
        ok: false,
        message: `import failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
  return results;
}

/** A SillyTavern chat, FableChat's own chat export, or a SillyTavern preset; null for anything else. */
async function importChatOrPreset(file: File): Promise<ImportResult | null> {
  if (!/\.jsonl?$/i.test(file.name) && file.type !== "application/json") return null;
  if (file.size > CHAT_CAPS.bytes) return /\.jsonl$/i.test(file.name) ? { file: file.name, ok: false, message: "not imported: the file is larger than 30 MB." } : null;
  const content = await file.text(), store = useFableStore.getState();
  const model = defaultModelFor(store);
  const done = (chat: Chat, skipped: number): ImportResult => {
    store.addImportedChat(chat);
    useUiStore.getState().setActiveSection("chats");
    return { file: file.name, ok: true, archive: true, message: `chat imported: ${chat.messages.length} lines${skipped ? `, ${skipped} left out (pictures, calls, system notes or unreadable)` : ""}. ` +
      "It has no memory yet: open the side panel's Memory tab and press Read this chat into memory." };
  };
  if (isSillyTavernChat(content)) {
    const parsed = parseSillyTavernChat(content);
    if ("error" in parsed) return { file: file.name, ok: false, message: `chat not imported: ${parsed.error}` };
    const who = byName(parsed.characterName, store.characters);
    if (!who) return { file: file.name, ok: false, message: `chat not imported: ${parsed.characterName} is not in your Library (or the name is there twice). Import and save the character first, then drop the chat again.` };
    return done(chatFromSillyTavern(parsed, who.id, model), parsed.skipped);
  }
  if (/\.jsonl$/i.test(file.name)) return { file: file.name, ok: false, message: "not a SillyTavern chat file." };
  let json: unknown;
  try { json = JSON.parse(content); } catch { return null; }
  if (isFableChat(json)) {
    const read = chatFromFable(json, store.characters, model);
    return "error" in read ? { file: file.name, ok: false, message: `chat not imported: ${read.error}` } : done(read.chat, read.skipped);
  }
  if (isSillyTavernPreset(json)) {
    const { preset, leftOut } = presetFromSillyTavern(json, file.name);
    const id = store.addPreset(preset.name);
    useFableStore.getState().updatePreset(id, preset);
    const set = Object.keys(preset.params).length + (preset.customPrompt ? 1 : 0) + (preset.prefill ? 1 : 0);
    return { file: file.name, ok: true, archive: true, message: `preset "${preset.name}" imported: ${set} setting${set === 1 ? "" : "s"} FableChat also has. ` +
      (leftOut.length ? `Left out, because there is no place for them here: ${leftOut.slice(0, 12).join(", ")}${leftOut.length > 12 ? ` and ${leftOut.length - 12} more` : ""}.` : "Nothing was left out.") };
  }
  return null;
}

async function decodeFile(file: File): Promise<ImportedCard | null> {
  if (/\.json$/i.test(file.name) || file.type === "application/json") {
    return convertPayload(JSON.parse(await file.text()), null);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPng(bytes)) return null;
  const payload = decodePngPayload(bytes);
  if (!payload) {
    return { kind: "unsupported", reason: "PNG has no embedded card data." };
  }
  return convertPayload(payload.json, payload.key);
}

/** FableChat's bundle from a trading-card PNG, checked; null for any other file. */
async function readBundle(file: File): Promise<CardBundle | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = readTextChunk(bytes, BUNDLE_KEY);
  if (!text) return null;
  try { return cleanBundle(JSON.parse(text)); } catch { return null; }
}

function blobOf(img: BundleImage): Blob {
  return new Blob([(base64ToBytes(img.data) ?? new Uint8Array()) as BlobPart], { type: img.type });
}

async function applyCard(
  card: ImportedCard,
  file: File,
  characterAlreadyOpened: boolean
): Promise<ImportResult> {
  const store = useFableStore.getState();
  const ui    = useUiStore.getState();

  switch (card.kind) {
    case "character": {
      // The editor reviews one character at a time — first card wins the dialog
      if (characterAlreadyOpened) {
        return {
          file: file.name,
          ok: false,
          message: "character skipped: review and save the first one, then drop this again.",
        };
      }
      // The card art itself becomes the avatar, overriding any avatar path
      // recorded inside the card JSON; a FableChat trading card carries the
      // plain portrait in its bundle, since its art is the framed card face.
      const draft = { ...card.draft };
      const bundle = await readBundle(file);
      const portrait = bundle?.portrait ? await imageToAvatar(blobOf(bundle.portrait)) : null;
      if (portrait) draft.avatar = portrait;
      else {
        const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
        const avatar = isPng(head) && !isBlankArt(head) ? await imageToAvatar(file) : null;
        if (avatar) draft.avatar = avatar;
      }
      let extra = "";
      if (bundle?.references?.length) {
        const refs: string[] = [];
        for (const r of bundle.references) {
          const url = await imageToAvatar(blobOf(r));
          if (url) refs.push(url);
        }
        if (refs.length) {
          draft.referenceImages = refs;
          extra += ` ${refs.length} reference picture${refs.length === 1 ? "" : "s"} added.`;
        }
      }
      if (bundle?.openers?.length) {
        // Idempotent: a first message already saved (same name and text) is not added twice
        let added = 0;
        for (const o of bundle.openers) {
          const have = useFableStore.getState().openers.some((x) => x.name === o.name && x.text === o.text);
          if (!have) { store.addOpener({ name: o.name, text: o.text }); added++; }
        }
        if (added) extra += ` ${added} saved first message${added === 1 ? "" : "s"} added to the Library.`;
      }
      if (card.embeddedBook) {
        const { id, count, reused } = linkOrImportBook(card.embeddedBook);
        // Linked, so the character's own world travels with it when exported again
        draft.lorebookId = id;
        extra += reused
          ? ` Linked to the lorebook "${card.embeddedBook.name}" already in your library.`
          : ` Embedded lorebook "${card.embeddedBook.name}" imported and linked (${count} entries).`;
      }
      ui.openCharacterEditor(null, draft);
      ui.setActiveSection("characters");
      return {
        file: file.name,
        ok: true,
        message: `character "${draft.name}" ready for review in the editor.${extra}`,
      };
    }

    case "lorebook": {
      const { count } = importBook(card.book);
      ui.setActiveSection("lorebooks");
      return { file: file.name, ok: true, message: `lorebook "${card.book.name}" imported (${count} entries).` };
    }

    case "persona": {
      const id = store.addPersona({ name: card.name, description: card.description, ...(card.image ? { image: card.image } : {}) });
      // Yours stays yours: a persona from a file becomes who you are only when you had none
      const first = !useFableStore.getState().activePersonaId;
      if (first) store.setActivePersona(id);
      ui.setActiveSection("characters");
      return { file: file.name, ok: true, message: `persona "${card.name}" imported${first ? " and set active" : ". Choose it in Library → Personas to play as them"}.` };
    }

    case "scenario": {
      // Scenarios used to be flattened into always-on lorebooks; now they land
      // in the Scenarios library where the chat builder can pick them (and the
      // opening message survives the import).
      const text = card.book.entries.map((e) => e.value.trim()).filter(Boolean).join("\n\n");
      store.addScenario({
        name: card.name,
        scenario: text,
        firstMessage: card.firstMessage,
      });
      ui.setActiveSection("scenarios");
      return {
        file: file.name,
        ok: true,
        message: `scenario "${card.name}" imported${card.firstMessage ? " with its opening message" : ""} — pick it when building a chat.`,
      };
    }

    case "unsupported":
      return { file: file.name, ok: false, message: card.reason };
  }
}
