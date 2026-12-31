"use client";

/** Whether a model that can think does so before each reply. OpenRouter's models decide for themselves. */
export function ThinkingSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 cursor-pointer">
      <input
        type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-[var(--purple)] cursor-pointer"
      />
      <span className="min-w-0">
        <span className="block text-xs font-medium">Think before replying</span>
        <span className="block text-[11px] leading-snug text-[var(--muted-fg)]">
          For models that can. Replies take several times longer, and the thinking counts toward Max tokens.
        </span>
      </span>
    </label>
  );
}
