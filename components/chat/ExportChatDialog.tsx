"use client";

// ─── "Export this chat" ───────────────────────────────────────────────────────
// Pick a format (lib/chat/chatExport.ts) and what goes with it: pictures and
// clips (each optional, always offered), and, for FableChat's own format, the
// memory. Spoken replies are never exported. Shown from a chat's row
// in Chats and in Archive.

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useFableStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { storyFromChat } from "@/lib/cards/story";
import { exportStory } from "@/lib/cards/export";
import { FORMATS, exportChat, mediaOf, transcript, type ChatExportOptions } from "@/lib/chat/chatExport";
import type { Chat } from "@/lib/types";

export function ExportChatDialog({ chat, open, onClose }: { chat: Chat; open: boolean; onClose: () => void }) {
  const characters = useFableStore((s) => s.characters);
  const imageJobs = useFableStore((s) => s.imageJobs);
  const personaName = useFableStore((s) => s.personas.find((p) => p.id === s.activePersonaId)?.name);
  const [opts, setOpts] = useState<ChatExportOptions>({ format: "html", pictures: true, clips: true, voiceNotes: true, memory: true });
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const ctx = { chat, characters, imageJobs, userName: personaName ?? "You" };
  // What there is to include, so options with nothing behind them are not offered
  const all = mediaOf(transcript(ctx, { pictures: true, clips: true }));
  const count = (k: string) => all.filter((m) => m.kind === k).length;
  const has = { image: count("image"), video: count("video"), audio: count("audio") };
  const noMedia = opts.format === "jsonl";
  const fmt = FORMATS.find((f) => f.id === opts.format)!;
  /** Media that will actually go in: ticked, and the chat has some */
  const anyMedia = (opts.pictures && has.image > 0) || (opts.clips && has.video > 0) || (opts.voiceNotes !== false && has.audio > 0);
  const inPage = opts.format === "html" || (opts.format === "story" && !opts.storyMarkdown);
  const withFiles = !noMedia && !inPage && anyMedia;

  const run = async () => {
    setResult(null);
    setBusy("Getting ready");
    try {
      const r = await exportChat(ctx, opts, (done, total) => setBusy(total ? `Collecting media ${done}/${total}` : "Writing the file"));
      setResult({ kind: r.missing ? "error" : "ok", text: `Saved ${r.file}.${r.chapters === undefined ? "" : r.chapters ? ` ${r.chapters} chapter${r.chapters === 1 ? "" : "s"}.` : " Memory has written no scenes for this chat yet, so it is in one piece."}${r.missing ? ` ${r.missing} picture${r.missing === 1 ? "" : "s"} or clip${r.missing === 1 ? "" : "s"} could not be fetched (an image card's picture needs ComfyUI running) and ${r.missing === 1 ? "is" : "are"} left out.` : ""}` });
    } catch (e) {
      setResult({ kind: "error", text: `Export failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(null);
    }
  };

  const shareStory = async () => {
    setResult(null);
    const s = useFableStore.getState(), parts = storyFromChat(chat, s);
    if ("error" in parts) return setResult({ kind: "error", text: `Not saved: ${parts.error}` });
    setBusy("Writing the story");
    try {
      const r = await exportStory(parts, s.lorebooks);
      setResult({ kind: r.skipped.length ? "error" : "ok", text: `Saved ${r.file}: ${r.count} card${r.count === 1 ? "" : "s"}.${r.skipped.length ? ` Left out: ${r.skipped.join("; ")}.` : ""}` });
    } catch (e) {
      setResult({ kind: "error", text: `Story not saved: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(null);
    }
  };

  const box = (key: "pictures" | "clips" | "voiceNotes" | "memory", label: string, n?: number) => (
    <label className="flex items-center gap-2 text-sm cursor-pointer">
      <input type="checkbox" checked={opts[key] !== false} onChange={(e) => setOpts({ ...opts, [key]: e.target.checked })}
        className="h-4 w-4 accent-[var(--purple)]" aria-label={label} />
      <span>{label}{n !== undefined && <span className="text-[11px] text-[var(--muted-fg)]"> ({n})</span>}</span>
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) { setResult(null); onClose(); } }}>
      <DialogContent className="max-w-md p-5 space-y-4" aria-describedby={undefined} onClick={(e) => e.stopPropagation()}>
        <DialogTitle>Export “{chat.name}”</DialogTitle>

        <div role="radiogroup" aria-label="Format" className="space-y-1.5">
          {FORMATS.map((f) => (
            <label key={f.id} className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer ${opts.format === f.id ? "border-[var(--purple)] bg-[var(--purple-light)]" : "border-[var(--border)]"}`}>
              <input type="radio" name="export-format" checked={opts.format === f.id} onChange={() => setOpts({ ...opts, format: f.id })}
                className="mt-1 accent-[var(--purple)]" aria-label={f.label} />
              <span>
                <span className="block text-sm font-medium">{f.label} <span className="text-[11px] font-normal text-[var(--muted-fg)]">.{f.ext}</span></span>
                <span className="block text-[11px] text-[var(--muted-fg)]">{f.note}</span>
              </span>
            </label>
          ))}
        </div>

        {noMedia ? (
          <p className="text-[11px] text-[var(--muted-fg)]">SillyTavern chat files hold the words only.</p>
        ) : (
          <div className="space-y-1.5">
            <div className="text-xs font-medium">Include</div>
            {box("pictures", "Pictures", has.image)}
            {has.video > 0 && box("clips", "Clips", has.video)}
            {has.audio > 0 && box("voiceNotes", "Voice notes", has.audio)}
            {opts.format === "json" && box("memory", "Memory (facts and Core Memory)")}
            {opts.format === "story" && (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={!!opts.storyMarkdown} onChange={(e) => setOpts({ ...opts, storyMarkdown: e.target.checked })}
                  className="h-4 w-4 accent-[var(--purple)]" aria-label="As Markdown" />
                <span>As Markdown, not a web page</span>
              </label>
            )}
            <p className="text-[11px] text-[var(--muted-fg)]">
              {!anyMedia ? "Words only, one file."
                : inPage ? "One file: pictures, clips and voice notes are inside the page."
                : withFiles ? "A .zip: the file plus a media folder." : "One file."}
            </p>
          </div>
        )}

        <div className="rounded-lg border border-[var(--border)] p-2.5 space-y-1.5">
          <div className="text-xs font-medium">Share as a story</div>
          <p className="text-[11px] text-[var(--muted-fg)]">
            One file with this chat&apos;s characters, who you play, its lorebooks, its setting and its first line, and none of what was said. Dropped into FableChat it opens ready to play; other apps still read the cards inside.
          </p>
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void shareStory()}>Save story package</Button>
        </div>

        {result && <div role="status" className={`text-xs ${result.kind === "error" ? "text-red-600" : "text-green-700"}`}>{result.text}</div>}

        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => { setResult(null); onClose(); }}>Close</Button>
          <Button variant="purple" size="sm" disabled={!!busy} onClick={() => void run()}>
            {busy ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Download className="h-3 w-3 mr-1.5" />}
            {busy ?? `Export as ${fmt.label}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
