// ─── Voice notes ──────────────────────────────────────────────────────────────
// A character's "[voice note: …]" in a reply (only when you allowed them to
// send voice notes, they have a voice, and voice is set up) becomes an audio
// attachment on the message: optionally reviewed, then spoken in their voice by
// the voice server, stored as an asset, and remembered as a dated fact. The
// same switch → attachment → review → asset → fact path as photos.

import { useFableStore } from "@/lib/store";
import { sendJson } from "@/lib/api/client";
import { contactSettings } from "@/lib/chat/photos";
import { whileMaking } from "@/lib/chat/inflight";
import { hasVoice } from "@/lib/media/voice";
import type { Attachment, Character } from "@/lib/types";

/** The voice server reads at most this much in one note */
const MAX_WORDS = 600;

const MARKER = /^[ \t]*\[(?:voice ?note|voice ?message|voicemail)\s*:\s*([^\]\n]{1,600})\]\s*$/gim;

/** The reply without its voice-note markers, and the words of the (first) note. */
export function takeVoiceNote(text: string): { text: string; words: string | null } {
  let words: string | null = null;
  const clean = text.replace(MARKER, (_whole, what: string) => {
    words ??= what.trim().replace(/^["“']+|["”']+$/g, "").trim() || null;
    return "";
  }).replace(/\n{3,}/g, "\n\n").trim();
  return { text: clean, words };
}

const newId = () => `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Put a voice note on a message. With review on, its words wait for you; otherwise it is recorded straight away. */
export async function startVoiceNote(chatId: string, messageId: string, character: Character, words: string): Promise<void> {
  const settings = await contactSettings();
  const att: Attachment = { id: newId(), kind: "audio", status: "pending", prompt: words.slice(0, MAX_WORDS), awaitingReview: settings.reviewMedia };
  useFableStore.getState().setAttachment(chatId, messageId, att);
  if (!settings.reviewMedia) await makeVoiceNote(chatId, messageId, att.id, character.id);
}

/** Record (or re-record) a voice note with its current words. */
export function makeVoiceNote(chatId: string, messageId: string, attachmentId: string, characterId: string, wordsOverride?: string): Promise<void> {
  return whileMaking(attachmentId, () => noteNow(chatId, messageId, attachmentId, characterId, wordsOverride));
}

async function noteNow(chatId: string, messageId: string, attachmentId: string, characterId: string, wordsOverride?: string): Promise<void> {
  const st = useFableStore.getState();
  const msg = st.chats.find((c) => c.id === chatId)?.messages.find((m) => m.id === messageId);
  const att = msg?.attachments?.find((a) => a.id === attachmentId);
  const character = st.characters.find((c) => c.id === characterId);
  if (!msg || !att) return;
  const update = (patch: Partial<Attachment>) => {
    const cur = useFableStore.getState().chats.find((c) => c.id === chatId)?.messages.find((m) => m.id === messageId)?.attachments?.find((a) => a.id === attachmentId);
    if (cur) useFableStore.getState().setAttachment(chatId, messageId, { ...cur, ...patch });
  };
  // Try again must say why it cannot, not do nothing
  if (!character) { update({ status: "failed", awaitingReview: false, error: "Whoever recorded this is no longer in your library." }); return; }
  if (!hasVoice(character.voice)) { update({ status: "failed", awaitingReview: false, error: `${character.name} has no voice yet: choose one in their editor (Voice).` }); return; }
  const words = (wordsOverride ?? att.prompt ?? "").trim().slice(0, MAX_WORDS);
  if (!words) { update({ status: "failed", awaitingReview: false, error: "There is nothing to say in it." }); return; }
  update({ status: "pending", awaitingReview: false, error: undefined, prompt: words });

  const r = await sendJson<{ ok?: boolean; url?: string; error?: string }>("POST", "/api/voice/speak?store=1", { text: words, voice: character.voice })
    .catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }) as { ok?: boolean; url?: string; error?: string });
  if (!r.url) { update({ status: "failed", error: r.error ?? "the voice server gave no audio" }); return; }
  update({ status: "ready", url: r.url });

  // Remembered like a photo: a dated fact the character can recall. Recorded again
  // with other words, the note they remember is the new one, not both.
  try {
    if (att.factId !== undefined) await sendJson("DELETE", `/api/drawer/facts?chatId=${encodeURIComponent(chatId)}&factId=${att.factId}`);
    const r2 = await sendJson<{ factId?: number }>("POST", "/api/drawer/facts", {
      chatId, subjectId: character.id, predicate: "sent_voice_note", objectLiteral: words.slice(0, 300), importance: 0.5,
      ...(msg.attendance ? { knownTo: [...msg.attendance.memberIds, "player"] } : {}),
    });
    update({ factId: typeof r2.factId === "number" ? r2.factId : undefined });
  } catch (e) {
    console.warn("[voice note] could not record it in memory:", e instanceof Error ? e.message : e);
  }
}
