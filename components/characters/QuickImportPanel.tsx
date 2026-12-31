"use client";

// ─── Quick Import ─────────────────────────────────────────────────────────────
// Paste a character written any way — a JanitorAI dump, headed sections, W++, a
// JSON export — and see how it would be split into fields before anything is
// applied. The parser never drops text (what it cannot place lands in
// Description with its label); this adds a checkbox per field so a wrong guess
// can be left out rather than fixed afterwards. Sort with AI reads text the rules
// can't (plain prose); it places your sentences, it never rewrites them.

import { useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { parseCardText, toCharacterFields } from "@/lib/cards/textParser";
import { FieldReview, type QuickImportResult } from "./FieldReview";
import { useWriter } from "./useWriter";

export function QuickImportPanel({ onApply }: { onApply: (result: QuickImportResult) => void }) {
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<{ result: QuickImportResult; note: string; n: number } | null>(null);
  const { ask, busy, error, stop } = useWriter();

  const show = (result: QuickImportResult, note: string) => setParsed((p) => ({ result, note, n: (p?.n ?? 0) + 1 }));
  const sort = () => {
    const r = parseCardText(text);
    show({ fields: toCharacterFields(r), tags: r.tags }, r.notes[0] ?? "Sorted.");
  };
  const sortWithAi = async () => {
    setParsed(null);
    const r = await ask<QuickImportResult & { unplaced: number }>({ task: "sort", text });
    if (r) show({ fields: r.fields, tags: r.tags }, `Sorted by AI, in your own words.${r.unplaced ? ` ${r.unplaced} it could not place went to Description.` : ""}`);
  };

  return (
    <details className="rounded-lg border border-[var(--border)] px-3 py-2">
      <summary className="cursor-pointer select-none text-xs font-medium text-[var(--foreground)]">
        <ClipboardPaste className="inline h-3 w-3 mr-1 -mt-0.5" />
        Quick import <span className="font-normal text-[var(--muted-fg)]">— paste a character and sort it into fields</span>
      </summary>
      <div className="mt-3 space-y-2">
        <Textarea
          value={text}
          onChange={(e) => { stop(); setText(e.target.value); setParsed(null); }}
          rows={5}
          placeholder={"Paste anything: headed sections (Personality: …), W++, a JSON card, or plain paragraphs."}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={sort} disabled={busy || !text.trim()}>Sort into fields</Button>
          <Button size="sm" variant="outline" onClick={sortWithAi} disabled={busy || !text.trim()}
            title="For plain prose with no headings. Runs on the model chosen in Write with AI.">{busy ? "Sorting…" : "Sort with AI"}</Button>
          {busy && <Button size="sm" variant="ghost" onClick={stop}>Stop</Button>}
        </div>
        {error && <p className="text-[11px] text-red-600">{error}</p>}
        {parsed && (
          <FieldReview key={parsed.n} result={parsed.result}
            note={`${parsed.note} Untick anything it got wrong. Fields you have already filled in are added to, not replaced.`}
            onApply={(r) => { onApply(r); setText(""); setParsed(null); }} />
        )}
      </div>
    </details>
  );
}
