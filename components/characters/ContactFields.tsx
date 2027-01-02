"use client";

// ─── Contact: what a character may do on their own ────────────────────────────
// Both switches are off until you turn them on, and do nothing while
// Settings → Contact & media is off.

import { STORY_TRIGGERS, type CharacterContact } from "@/lib/media/contact";
import { RANDOM_CALL_DAY, RANDOM_CALL_GAP, WAKE, fromMinutes, toMinutes, type ContactMode, type StoryTrigger } from "@/lib/outreach/rules";

const WAITS = [30, 60, 120, 240, 480, 1440];
const waitLabel = (m: number) => (m < 60 ? `${m} minutes` : m === 1440 ? "a day" : `${m / 60} hour${m === 60 ? "" : "s"}`);

export function ContactFields({ value, onChange, who }: { value: CharacterContact; onChange: (v: CharacterContact) => void; who: string }) {
  const set = (patch: Partial<CharacterContact>) => onChange({ ...value, ...patch });
  const wakeUps = value.wakeUps ?? [];
  const off = new Set(value.off ?? []);
  const toggle = (t: StoryTrigger) => { const n = new Set(off); if (n.has(t)) n.delete(t); else n.add(t); set({ off: [...n] }); };
  const mode = value.mode ?? "story";
  const sel = "h-8 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 text-xs";
  return (
    <div className="rounded-lg border border-[var(--border)] px-3 py-2 space-y-3" role="group" aria-label="Contact">
      <div className="text-xs font-medium text-[var(--foreground)]">Contact <span className="font-normal text-[var(--muted-fg)]">— needs Contact &amp; media on in Settings; until then {who} is never told</span></div>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={!!value.photos} onChange={(e) => set({ photos: e.target.checked })} aria-label="May send you photos" className="mt-0.5 h-4 w-4 accent-[var(--purple)] cursor-pointer" />
        <span><span className="block text-xs font-medium">May send you photos</span><span className="block text-[11px] text-[var(--muted-fg)]">{who} may choose to send a photo in a reply, drawn as set above.</span></span>
      </label>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={!!value.voiceNotes} onChange={(e) => set({ voiceNotes: e.target.checked })} aria-label="May send you voice notes" className="mt-0.5 h-4 w-4 accent-[var(--purple)] cursor-pointer" />
        <span><span className="block text-xs font-medium">May send you voice notes</span><span className="block text-[11px] text-[var(--muted-fg)]">{who} may choose to record a short voice note in a reply. Needs a voice chosen under Voice, and Voice set up in Settings → Media.</span></span>
      </label>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={!!value.canContact} onChange={(e) => set({ canContact: e.target.checked })} aria-label="May contact you" className="mt-0.5 h-4 w-4 accent-[var(--purple)] cursor-pointer" />
        <span><span className="block text-xs font-medium">May contact you</span><span className="block text-[11px] text-[var(--muted-fg)]">{who} may text you first after you have been quiet a while, in your latest chat with them, while a FableChat tab is open.</span></span>
      </label>
      {value.canContact && (
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={!!value.calls} onChange={(e) => set({ calls: e.target.checked })} aria-label="May call you" className="mt-0.5 h-4 w-4 accent-[var(--purple)] cursor-pointer" />
          <span><span className="block text-xs font-medium">May call you</span><span className="block text-[11px] text-[var(--muted-fg)]">For what would not wait for a text (making up after trust broke, or a long silence), {who} phones instead: their chat rings in Recent Chats and you answer or decline.</span></span>
        </label>
      )}
      {value.canContact && (
        <div className="space-y-1.5 border-l-2 border-[var(--border)] pl-4">
          <div className="text-xs font-medium">Set times</div>
          {wakeUps.map((w, i) => (
            <div key={i} className="flex items-center gap-2 text-xs">
              <input type="time" aria-label={`Set time ${i + 1}`} value={fromMinutes(w.at)} className={sel}
                onChange={(e) => { const at = toMinutes(e.target.value); if (at !== null) set({ wakeUps: wakeUps.map((x, k) => (k === i ? { ...x, at } : x)) }); }} />
              <input type="text" aria-label={`What set time ${i + 1} is for`} value={w.note} maxLength={WAKE.note} placeholder="what for: morning hello, ask about the interview"
                onChange={(e) => set({ wakeUps: wakeUps.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)) })} className={`${sel} flex-1 min-w-0`} />
              <button type="button" aria-label={`Remove set time ${i + 1}`} onClick={() => set({ wakeUps: wakeUps.filter((_, k) => k !== i) })}
                className="text-[var(--muted-fg)] hover:text-red-600 cursor-pointer px-1">×</button>
            </div>
          ))}
          {wakeUps.length < WAKE.max && (
            <button type="button" onClick={() => set({ wakeUps: [...wakeUps, { at: [480, 720, 1080, 1260, 600].find((t) => !wakeUps.some((w) => w.at === t)) ?? 480, note: "" }] })}
              className="text-xs text-[var(--purple)] hover:underline cursor-pointer">+ Add a time</button>
          )}
          <p className="text-[11px] text-[var(--muted-fg)]">
            {who} writes to you at these times, once each a day, whatever else is going on. Quiet hours, Do not disturb and the daily limits still hold, and it only happens while FableChat is open.
          </p>
        </div>
      )}
      {value.canContact && value.calls && (
        <div className="space-y-1 border-l-2 border-[var(--border)] pl-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-2"><span className="font-medium">Also call</span>
              <select aria-label="Calls now and then" value={value.randomCalls?.perDay ?? 0}
                onChange={(e) => { const n = Number(e.target.value); set({ randomCalls: n ? { perDay: n, gapHours: value.randomCalls?.gapHours ?? 2 } : undefined }); }} className={sel}>
                <option value={0}>only when the story calls for it</option>
                {RANDOM_CALL_DAY.map((n) => <option key={n} value={n}>now and then, up to {n} a day</option>)}
              </select>
            </label>
            {value.randomCalls && (
              <label className="flex items-center gap-2"><span>at least</span>
                <select aria-label="Hours between calls" value={value.randomCalls.gapHours}
                  onChange={(e) => set({ randomCalls: { ...value.randomCalls!, gapHours: Number(e.target.value) } })} className={sel}>
                  {RANDOM_CALL_GAP.map((h) => <option key={h} value={h}>{h === 1 ? "an hour" : `${h} hours`} apart</option>)}
                </select>
              </label>
            )}
          </div>
          <p className="text-[11px] text-[var(--muted-fg)]">
            {value.randomCalls
              ? `At random times outside quiet hours, about ${value.randomCalls.perDay === 1 ? "once" : `${value.randomCalls.perDay} times`} a day, never while you are in the middle of writing. Story calls still happen too, and every call counts toward the overall daily limit.`
              : `${who} calls only when something in the story calls for it.`}
          </p>
        </div>
      )}
      {value.canContact && (
        <div className="space-y-3 border-l-2 border-[var(--border)] pl-4">
          <label className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium">When</span>
            <select aria-label="When they reach out" value={mode} onChange={(e) => set({ mode: e.target.value as ContactMode })} className={sel}>
              <option value="story">When something in the story calls for it</option>
              <option value="timed">On a routine (morning, evening, after a while)</option>
              <option value="both">Both</option>
            </select>
          </label>
          {mode !== "timed" && (
            <div className="space-y-1">
              {STORY_TRIGGERS.map((t) => (
                <label key={t.id} className="flex items-start gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={!off.has(t.id)} onChange={() => toggle(t.id)} aria-label={t.label} className="mt-0.5 accent-[var(--purple)]" />
                  <span><span className="font-medium">{t.label}</span> <span className="text-[var(--muted-fg)]">— {t.hint}</span></span>
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="flex items-center gap-2"><span>Wait at least</span>
              <select aria-label="Wait before reaching out" value={value.waitMinutes ?? 120} onChange={(e) => set({ waitMinutes: Number(e.target.value) })} className={sel}>
                {WAITS.map((w) => <option key={w} value={w}>{waitLabel(w)}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2"><span>Follow-ups</span>
              <select aria-label="Follow-ups" value={value.maxFollowUps ?? 2} onChange={(e) => set({ maxFollowUps: Number(e.target.value) })} className={sel}>
                <option value={0}>none</option><option value={1}>1</option><option value={2}>2</option>
              </select>
            </label>
            <label className="flex items-center gap-2"><span>Their daily limit</span>
              <select aria-label="Their daily limit" value={value.dailyLimit ?? ""} onChange={(e) => set({ dailyLimit: e.target.value === "" ? undefined : Number(e.target.value) })} className={sel}>
                <option value="">the overall one</option>{[1, 2, 3, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <p className="text-[11px] text-[var(--muted-fg)]">Each follow-up waits twice as long as the last; when you reply, the count starts again. Quiet hours and the overall daily limit are in Settings → Contact &amp; media.</p>
        </div>
      )}
    </div>
  );
}
