"use client";

import { useState } from "react";
import { useFableStore, DEFAULT_UTILITY_MODEL } from "@/lib/store";
import { MEMORY_MODEL } from "@/lib/llm/memoryModel";
import { chatModel, localModelsOf } from "@/lib/chat/speakerModel";
import { isGroupChat } from "@/lib/chat/attendance";
import { uploadImage } from "@/lib/chat/assets";
import { useInspectedCharacter, noCharacterText } from "@/lib/hooks/useInspectedCharacter";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Section } from "./Section";
import { CharacterHero } from "./CharacterHero";
import { ExternalLink, Edit2, Heart, Shield, Flame, Link2, CloudSun, UserRound, ChevronDown, Check } from "lucide-react";
import { useUiStore } from "@/lib/store/ui";
import { useDrawerRead } from "@/lib/hooks/useDrawerRead";
import type { DrawerStat } from "@/lib/api/dto";
import type { StatName } from "@/lib/db/models";
import { STAT_COLORS, STAT_FALLBACK_COLOR } from "@/lib/ui/statColors";

// ─── Types ────────────────────────────────────────────────────────────────────

interface RelationshipGroup {
  targetId:   string;
  targetName: string;
  stats:      Array<{ name: StatName; value: number; decayRate: number }>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STAT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  affection:  Heart,
  trust:      Shield,
  desire:     Flame,
  connection: Link2,
  mood:       CloudSun,
};

function StatBar({ name, value }: { name: StatName; value: number }) {
  const Icon    = STAT_ICONS[name] ?? Heart;
  const color   = STAT_COLORS[name] ?? STAT_FALLBACK_COLOR;
  const pct     = Math.min(100, Math.max(0, ((value + 100) / 200) * 100));
  const display = value >= 0 ? `+${value.toFixed(0)}` : value.toFixed(0);

  return (
    <div className="flex items-center gap-2">
      <span style={{ color }} className="flex-shrink-0 leading-none">
        <Icon className="h-3 w-3" />
      </span>
      <span className="text-[11px] text-[var(--muted-fg)] w-16 flex-shrink-0 capitalize">{name}</span>
      <div className="flex-1 h-1.5 rounded-full bg-[var(--border)] overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-[11px] font-mono text-[var(--foreground)] w-8 text-right flex-shrink-0">
        {display}
      </span>
    </div>
  );
}

// ─── A model of their own (group chats) ──────────────────────────────────────

/** Which model this member answers with in this chat. Shown in groups only. */
/** A picture behind this chat's lines: display only, kept as an asset on the chat */
function ChatBackground() {
  const { chats, activeChatId, setChatBackground } = useFableStore();
  const [said, setSaid] = useState<string | null>(null);
  const chat = chats.find((c) => c.id === activeChatId);
  if (!chat) return null;
  return (
    <Section title="Background picture" defaultOpen={!!chat.background}>
      <div className="text-[10px] text-[var(--muted-fg)]">A picture behind the lines of this chat, faded so the words stay readable. Only you see it; no model does.</div>
      <div className="flex items-center gap-2">
        <label className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border)] px-2.5 text-[11px] hover:bg-[var(--muted)]">
          {chat.background ? "Change picture" : "Choose a picture"}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" aria-label="Choose a background picture for this chat"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setSaid("Saving…");
              try { setChatBackground(chat.id, await uploadImage(file)); setSaid(null); }
              catch (err) { setSaid(`That picture could not be saved: ${err instanceof Error ? err.message : String(err)}`); }
            }} />
        </label>
        {chat.background && <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={() => setChatBackground(chat.id, null)}>Remove</Button>}
      </div>
      {said && <div role="status" className="text-[10px] text-[var(--muted-fg)]">{said}</div>}
    </Section>
  );
}

function MemberModel({ characterId, name }: { characterId: string; name: string }) {
  const chat = useFableStore((s) => s.chats.find((c) => c.id === s.activeChatId));
  const customModels = useFableStore((s) => s.customModels);
  const utilityModel = useFableStore((s) => s.providerSettings.ollama.utilityModel ?? DEFAULT_UTILITY_MODEL);
  const setMemberModel = useFableStore((s) => s.setMemberModel);
  // The header's model picker keeps this list current (useModelCatalog)
  const models = useFableStore((s) => s.availableModels);
  if (!chat || !isGroupChat(chat) || !chat.memberIds?.includes(characterId)) return null;

  const own = chat.memberModels?.[characterId];
  const listed = [...customModels, ...models.filter((m) => m.id !== utilityModel && m.id !== MEMORY_MODEL.id && !/embed/i.test(m.id))];
  // A choice whose model is not listed now (its program is closed) still shows, so the box tells the truth
  const all = own && !listed.some((m) => m.id === own.modelId) ? [{ id: own.modelId, name: own.modelId, providerId: own.providerId }, ...listed] : listed;
  const local = localModelsOf(chat);
  return (
    <Section title="Model in this chat" defaultOpen={!!own}>
      <select
        aria-label={`Model ${name} answers with`}
        value={own?.modelId ?? ""}
        onChange={(e) => {
          const m = all.find((x) => x.id === e.target.value);
          setMemberModel(chat.id, characterId, m ? { providerId: m.providerId ?? "ollama", modelId: m.id } : null);
        }}
        className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-xs"
      >
        <option value="">Same as the chat ({chatModel(chat).modelId})</option>
        {all.map((m) => <option key={`${m.providerId}:${m.id}`} value={m.id}>{m.name ?? m.id} · {m.providerId}</option>)}
      </select>
      <p className="text-[11px] text-[var(--muted-fg)] leading-snug">
        {name} answers with this model here, the others with theirs. Memory and the narrator stay on the chat&apos;s model.
      </p>
      {local.length > 1 && (
        <p role="alert" className="text-[11px] text-amber-700 leading-snug">
          This group now uses {local.length} models on this computer ({local.join(", ")}). If they do not fit in memory together, each change of speaker waits for one to unload and the other to load.
        </p>
      )}
    </Section>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export function CharacterTab() {
  const { activeChatId, extractionVersion, personas, activePersonaId, setActivePersona } = useFableStore();
  const { openCharacterEditor, setActiveSection } = useUiStore();
  const { character, deleted } = useInspectedCharacter();
  const persona = personas.find((p) => p.id === activePersonaId);
  const [personaPickerOpen, setPersonaPickerOpen] = useState(false);

  const characterId = character?.id;

  const key       = `${activeChatId}:${characterId}:${extractionVersion}`;
  const chatParam = `chatId=${encodeURIComponent(activeChatId ?? "")}`;
  const ready     = !!characterId && !!activeChatId;

  // Two reads, one key: the summary carries the relationships, the stats call
  // is how this character feels about the player specifically. Keyed together
  // so a switch can't leave the previous character's stats on screen, and a
  // late success from one can't clear the other's error.
  const summary = useDrawerRead<{ relationships?: RelationshipGroup[] }>(
    key, ready ? `/api/drawer/summary/${encodeURIComponent(characterId!)}?${chatParam}` : null);
  const playerStatsRead = useDrawerRead<{ stats?: DrawerStat[] }>(
    key, ready ? `/api/drawer/stats?${chatParam}&observer=${encodeURIComponent(characterId!)}&target=player` : null);

  const relationships = summary.data?.relationships ?? [];
  const stats         = playerStatsRead.data?.stats ?? [];
  const drawerError   = summary.error ?? playerStatsRead.error;

  if (!character) {
    return (
      <div className="p-4 text-center text-sm text-[var(--muted-fg)]">
        {noCharacterText(deleted)}
      </div>
    );
  }

  // Find the "player → character" stat row for display
  const playerStats = stats.filter((s) => s.value !== null) as Array<DrawerStat & { value: number }>;

  return (
    <div className="p-3 space-y-3">
      {/* You (the active persona) first, then who you are talking to. Click to switch persona */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] overflow-hidden">
        <button
          onClick={() => setPersonaPickerOpen((v) => !v)}
          title="Switch persona"
          className="w-full flex items-center gap-3 p-3 text-left hover:bg-[var(--muted)] transition-colors cursor-pointer"
        >
          {persona
            ? <Avatar name={persona.name} src={persona.avatar} size="md" />
            : <div className="h-10 w-10 rounded-full bg-[var(--muted)] flex items-center justify-center flex-shrink-0">
                <UserRound className="h-5 w-5 text-[var(--muted-fg)]" />
              </div>}
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-fg)]">You are</div>
            <div className="text-sm font-semibold text-[var(--foreground)] truncate">
              {persona?.name ?? "No persona selected"}
            </div>
            {persona?.description && (
              <p className="text-[11px] text-[var(--muted-fg)] leading-snug line-clamp-2 mt-0.5">
                {persona.description}
              </p>
            )}
          </div>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--muted-fg)] flex-shrink-0 transition-transform ${personaPickerOpen ? "rotate-180" : ""}`}
          />
        </button>
        {personaPickerOpen && (
          <div className="border-t border-[var(--border)] p-1.5 space-y-0.5">
            {personas.map((p) => {
              const active = p.id === persona?.id;
              return (
                <button
                  key={p.id}
                  onClick={() => { setActivePersona(p.id); setPersonaPickerOpen(false); }}
                  className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--purple-light)] text-[var(--purple-fg)]"
                      : "hover:bg-[var(--muted)] text-[var(--foreground)]"
                  }`}
                >
                  <Avatar name={p.name} src={p.avatar} size="xs" />
                  <span className="flex-1 min-w-0 text-xs font-medium truncate">{p.name}</span>
                  {active && <Check className="h-3 w-3 flex-shrink-0" />}
                </button>
              );
            })}
            <button
              onClick={() => setActiveSection("characters")}
              className="w-full rounded-md px-2 py-1.5 text-left text-xs text-[var(--muted-fg)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] transition-colors cursor-pointer"
            >
              + Manage personas…
            </button>
          </div>
        )}
      </div>

      {/* ...and the character, large, with Call and Text */}
      <CharacterHero character={character} />

      <MemberModel characterId={character.id} name={character.name} />
      <ChatBackground />

      {drawerError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-600">
          Memory could not be loaded — {drawerError}
        </div>
      )}

      {/* What the memory system is tracking — the reason this tab exists */}
      {playerStats.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-[var(--muted-fg)] uppercase tracking-wider mb-2">
            How {character.name} feels about you
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 space-y-2">
            {playerStats.map((s) => (
              <StatBar key={s.name} name={s.name} value={s.value} />
            ))}
          </div>
        </div>
      )}

      {/* All relationships extracted from conversation */}
      {relationships.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-[var(--muted-fg)] uppercase tracking-wider mb-2">
            Known Relationships
          </div>
          <div className="space-y-2">
            {relationships.map((rel) => (
              <div
                key={rel.targetId}
                className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3"
              >
                <div className="text-xs font-medium text-[var(--foreground)] mb-2">
                  → {rel.targetName}
                </div>
                <div className="space-y-1.5">
                  {rel.stats.map((s) => (
                    <StatBar key={s.name} name={s.name} value={s.value} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* The full sheet stays a click away instead of flooding the panel */}
      <Section title="Character sheet" defaultOpen={false}>
        <div className="space-y-2">
          <p className="text-[11px] text-[var(--foreground)] leading-relaxed whitespace-pre-wrap">
            {character.description}
          </p>
          {character.personality && (
            <>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-fg)] pt-1">
                Personality
              </div>
              <p className="text-[11px] text-[var(--foreground)] leading-relaxed whitespace-pre-wrap">
                {character.personality}
              </p>
            </>
          )}
        </div>
      </Section>

      {/* Actions */}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={() => openCharacterEditor(character.id)}>
          <Edit2 className="h-3 w-3 mr-1.5" />
          Edit
        </Button>
        <Button variant="outline" size="sm" className="flex-1" onClick={() => setActiveSection("characters")}>
          <ExternalLink className="h-3 w-3 mr-1.5" />
          Full Profile
        </Button>
      </div>
    </div>
  );
}
