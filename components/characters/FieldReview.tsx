"use client";

// ─── Review before applying ───────────────────────────────────────────────────
// The list a sorted paste or an AI draft is shown in: a checkbox per field, so
// nothing reaches the character without being seen. A field you have already
// filled in starts unticked when it was written for you (`filled`), because what
// is ticked there is added after your words, never put in their place.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CHARACTER_FIELD_LABELS, CHARACTER_FIELD_ORDER, type CardField } from "@/lib/cards/textParser";

export interface QuickImportResult {
  fields: Partial<Record<CardField, string>>;
  tags: string[];
}

export function FieldReview({ result, note, filled, full, onApply }: {
  result: QuickImportResult; note: string;
  /** Fields that hold something already: these start unticked */
  filled?: CardField[];
  /** Show each field whole instead of its first line */
  full?: boolean;
  onApply: (result: QuickImportResult) => void;
}) {
  const [skip, setSkip] = useState<Set<CardField>>(() => new Set(filled));
  const entries = CHARACTER_FIELD_ORDER.filter((f) => result.fields[f]);
  const chosen = entries.filter((f) => !skip.has(f));
  if (!entries.length) return <p className="text-[11px] text-[var(--muted-fg)]">Nothing could be sorted from that text.</p>;
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] text-[var(--muted-fg)]">{note}</p>
      {entries.map((f) => (
        <label key={f} className="flex items-start gap-2 rounded-md bg-[var(--muted)] px-2 py-1.5 cursor-pointer">
          <input
            type="checkbox" checked={!skip.has(f)}
            onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(f)) n.delete(f); else n.add(f); return n; })}
            className="mt-0.5 h-3.5 w-3.5 accent-[var(--purple)]"
          />
          <span className="min-w-0 text-[11px]">
            <span className="font-medium text-[var(--foreground)]">{CHARACTER_FIELD_LABELS[f]}</span>
            {filled?.includes(f) && (
              <span className="text-[var(--muted-fg)]">{f === "name" ? " — you have one, so yours stays" : " — you have one; ticking adds this after it"}</span>
            )}
            <span className={full ? "block whitespace-pre-wrap break-words text-[var(--muted-fg)]" : "block text-[var(--muted-fg)] truncate"}>
              {full ? result.fields[f] : result.fields[f]!.replace(/\s+/g, " ").slice(0, 110)}
            </span>
          </span>
        </label>
      ))}
      {result.tags.length > 0 && <p className="text-[11px] text-[var(--muted-fg)]">Tags: {result.tags.join(", ")}</p>}
      <Button
        size="sm" variant="purple" disabled={chosen.length === 0}
        onClick={() => onApply({ fields: Object.fromEntries(chosen.map((f) => [f, result.fields[f]!])), tags: result.tags })}
      >
        Apply {chosen.length} field{chosen.length === 1 ? "" : "s"}
      </Button>
    </div>
  );
}
