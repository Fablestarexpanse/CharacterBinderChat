"use client";

// ─── Write with AI ────────────────────────────────────────────────────────────
// WriteWithAi: an idea in, a whole character out, reviewed field by field before
// any of it is applied. AiTextField: a text box that can be written or improved on
// its own; the suggestion sits under the box until you take it, and taking it can
// be undone. Both run on the model picked here, which is the memory model on this
// computer until you choose another (lib/server/writerModel.ts).

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { useFableStore } from "@/lib/store";
import { useModelCatalog } from "@/lib/hooks/useModelCatalog";
import { isProviderType } from "@/lib/llm/callers";
import type { CardField } from "@/lib/cards/textParser";
import type { WriteField } from "@/lib/cards/writer";
import { FieldReview, type QuickImportResult } from "./FieldReview";
import { useWriter } from "./useWriter";

/** What the character holds now, under the card format's field names */
export type WrittenSoFar = Partial<Record<CardField, string>>;

const LABELS = { ollama: "Ollama", lmstudio: "LM Studio", openrouter: "OpenRouter" } as const;

function WriterModelPicker() {
  const writer = useFableStore((s) => s.providerSettings.writer);
  const setProviderSetting = useFableStore((s) => s.setProviderSetting);
  const { models, loaded } = useModelCatalog();
  const list = (loaded ? models : []).filter((m) => isProviderType(m.providerId) && !/embed/i.test(m.id));
  const value = writer?.model ? `${writer.provider}|${writer.model}` : "";
  const known = !value || list.some((m) => `${m.providerId}|${m.id}` === value);
  return (
    <div className="space-y-1">
      <label className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted-fg)]">
        Written by
        <select
          value={value}
          onChange={(e) => {
            const [provider, ...id] = e.target.value.split("|");
            setProviderSetting("writer", isProviderType(provider) ? { provider, model: id.join("|") } : { provider: "ollama", model: "" });
          }}
          className="h-7 min-w-0 max-w-full flex-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 text-[11px] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--purple)]"
        >
          <option value="">The memory model on this computer</option>
          {!known && <option value={value}>{writer!.model} (not found now)</option>}
          {(["ollama", "lmstudio", "openrouter"] as const).map((p) => {
            const of = list.filter((m) => m.providerId === p);
            return of.length > 0 && (
              <optgroup key={p} label={LABELS[p]}>
                {of.map((m) => <option key={m.id} value={`${p}|${m.id}`}>{m.name}</option>)}
              </optgroup>
            );
          })}
        </select>
      </label>
      {writer?.model && writer.provider === "lmstudio" && (
        <p className="text-[11px] text-[var(--muted-fg)]">The first answer takes longer while LM Studio loads the model.</p>
      )}
      {writer?.model && writer.provider === "openrouter" && (
        <p className="text-[11px] text-[var(--muted-fg)]">Your idea and this character are sent to OpenRouter, and paid models cost credit.</p>
      )}
    </div>
  );
}

export function WriteWithAi({ idea, onIdea, written, onApply }: {
  idea: string; onIdea: (v: string) => void; written: WrittenSoFar; onApply: (r: QuickImportResult) => void;
}) {
  const { ask, busy, error, stop } = useWriter();
  const [draft, setDraft] = useState<{ result: QuickImportResult; filled: CardField[]; n: number } | null>(null);
  const write = async () => {
    const r = await ask<QuickImportResult>({ task: "draft", idea, character: written });
    if (!r) return;
    const filled = (Object.keys(r.fields) as CardField[]).filter((f) => written[f]?.trim());
    setDraft((d) => ({ result: { fields: r.fields, tags: r.tags }, filled, n: (d?.n ?? 0) + 1 }));
  };
  return (
    <details className="rounded-lg border border-[var(--border)] px-3 py-2">
      <summary className="cursor-pointer select-none text-xs font-medium text-[var(--foreground)]">
        <Sparkles className="inline h-3 w-3 mr-1 -mt-0.5" />
        Write with AI <span className="font-normal text-[var(--muted-fg)]">— describe them in a sentence and get a draft</span>
      </summary>
      <div className="mt-3 space-y-2">
        <Textarea value={idea} onChange={(e) => onIdea(e.target.value)} rows={3} aria-label="Your idea"
          placeholder="A grumpy lighthouse keeper who secretly writes poetry" />
        <WriterModelPicker />
        <div className="flex items-center gap-2">
          <Button size="sm" variant="purple" onClick={write} disabled={busy || !idea.trim()}>
            {busy ? "Writing…" : draft ? "Write another" : "Write"}
          </Button>
          {busy && <Button size="sm" variant="ghost" onClick={stop}>Stop</Button>}
        </div>
        {error && <p className="text-[11px] text-red-600">{error}</p>}
        {draft && !busy && (
          <FieldReview key={draft.n} result={draft.result} filled={draft.filled} full
            note="Tick what you want to keep. Nothing you have written is replaced."
            onApply={(r) => { onApply(r); setDraft(null); }} />
        )}
      </div>
    </details>
  );
}

export function AiTextField({ label, hint, field, value, onChange, rows, placeholder, idea, written }: {
  label: string; hint?: string; field: WriteField; value: string; onChange: (v: string) => void;
  rows: number; placeholder?: string; idea: string; written: WrittenSoFar;
}) {
  const { ask, busy, error, stop } = useWriter();
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [before, setBefore] = useState<{ old: string; used: string } | null>(null);
  const can = !!idea.trim() || Object.values(written).some((v) => v?.trim());
  const write = async () => {
    setSuggestion(null); setBefore(null);
    const r = await ask<{ text: string }>({ task: "field", field, idea, character: written });
    if (r) setSuggestion(r.text);
  };
  return (
    <Field label={label} hint={hint} action={busy
      ? <button type="button" onClick={stop} className="text-[11px] text-[var(--purple)] hover:underline">Writing… Stop</button>
      : <button type="button" onClick={write} disabled={!can} aria-label={`${value.trim() ? "Improve" : "Write"} ${label.toLowerCase()} with AI`}
          title={can ? undefined : "Write a name or an idea first"}
          className="whitespace-nowrap text-[11px] text-[var(--purple)] hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline">
          <Sparkles className="mr-0.5 -mt-0.5 inline h-3 w-3" />{value.trim() ? "Improve" : "Write"}
        </button>}>
      <Textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} placeholder={placeholder} aria-label={label} />
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      {suggestion !== null && (
        <div className="space-y-2 rounded-md bg-[var(--muted)] px-2 py-1.5">
          <p className="whitespace-pre-wrap break-words text-[11px] text-[var(--foreground)]">{suggestion}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="purple" onClick={() => { setBefore({ old: value, used: suggestion }); onChange(suggestion); setSuggestion(null); }}>
              {value.trim() ? "Replace mine" : "Use this"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSuggestion(null)}>{value.trim() ? "Keep mine" : "Discard"}</Button>
          </div>
        </div>
      )}
      {before && value === before.used && before.old.trim() && (
        <button type="button" onClick={() => { onChange(before.old); setBefore(null); }} className="text-[11px] text-[var(--purple)] hover:underline">
          Put mine back
        </button>
      )}
    </Field>
  );
}
