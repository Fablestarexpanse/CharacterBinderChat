"use client";

import { useRef, useState } from "react";
import { useDiscardGuard, DiscardBar, type CloseRelay } from "@/components/ui/discardGuard";
import { ImageLookFields, toLookDraft, fromLookDraft, type LookDraft } from "@/components/characters/ImageLookFields";
import { generatePortrait } from "@/lib/chat/portrait";
import { ReferencePictures } from "@/components/characters/ReferencePictures";
import { ContactFields } from "@/components/characters/ContactFields";
import { VoiceFields } from "@/components/characters/VoiceFields";
import type { CharacterVoice } from "@/lib/media/voice";
import type { CharacterContact } from "@/lib/media/contact";
import { useFableStore } from "@/lib/store";
import { changedFields } from "@/lib/store/changedFields";
import type { Character } from "@/lib/types";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { AvatarPicker } from "@/components/ui/AvatarPicker";
import { Trash2 } from "lucide-react";
import { Field } from "@/components/ui/field";
import { useUiStore } from "@/lib/store/ui";
import { chatsUsingCharacter, plural } from "@/lib/chat/references";
import { QuickImportPanel } from "./QuickImportPanel";
import type { QuickImportResult } from "./FieldReview";
import { AiTextField, WriteWithAi, type WrittenSoFar } from "./WriteWithAi";

// ─── Form state ───────────────────────────────────────────────────────────────

interface FormState {
  name:         string;
  avatar:       string;
  tags:         string;  // comma-separated in the UI
  description:  string;
  personality:  string;
  scenario:     string;
  firstMessage: string;
  // Card fields — collapsed under "Card details"
  exampleDialogue:         string;
  systemPrompt:            string;
  postHistoryInstructions: string;
  alternateGreetings:      string[];
  creator:                 string;
  creatorNotes:            string;
  lorebookId:              string;  // "" = none
  image:                   LookDraft;
  referenceImages:         string[];
  contact:                 CharacterContact;
  voice:                   CharacterVoice | undefined;
}

/** The form fields that are plain text (everything but the image look) */
type TextKey = Exclude<keyof FormState, "image" | "referenceImages" | "contact" | "voice" | "alternateGreetings">;

function toFormState(source: Partial<Character> | null): FormState {
  return {
    name:         source?.name ?? "",
    avatar:       source?.avatar ?? "",
    tags:         (source?.tags ?? []).join(", "),
    description:  source?.description ?? "",
    personality:  source?.personality ?? "",
    scenario:     source?.scenario ?? "",
    firstMessage: source?.firstMessage ?? "",
    exampleDialogue:         source?.exampleDialogue ?? "",
    systemPrompt:            source?.systemPrompt ?? "",
    postHistoryInstructions: source?.postHistoryInstructions ?? "",
    alternateGreetings:      source?.alternateGreetings ?? [],
    creator:                 source?.creator ?? "",
    creatorNotes:            source?.creatorNotes ?? "",
    lorebookId:              source?.lorebookId ?? "",
    image:                   toLookDraft(source?.image),
    referenceImages:         source?.referenceImages ?? [],
    contact:                 source?.contact ?? {},
    voice:                   source?.voice,
  };
}

/** The form as character fields. `source` is what was opened: it carries what the form does not show. */
function toCharacterData(form: FormState, source: Partial<Character> | null) {
  return {
    name:         form.name.trim(),
    avatar:       form.avatar.trim() || undefined,
    tags:         form.tags.split(",").map((t) => t.trim()).filter(Boolean),
    description:  form.description.trim(),
    personality:  form.personality.trim() || undefined,
    scenario:     form.scenario.trim()    || undefined,
    firstMessage: form.firstMessage.trim() || undefined,
    exampleDialogue:         form.exampleDialogue.trim()         || undefined,
    systemPrompt:            form.systemPrompt.trim()            || undefined,
    postHistoryInstructions: form.postHistoryInstructions.trim() || undefined,
    alternateGreetings: form.alternateGreetings.map((g) => g.trim()).filter(Boolean),
    creator:      form.creator.trim()      || undefined,
    creatorNotes: form.creatorNotes.trim() || undefined,
    // Not editable here, but part of the card: carried through from what was
    // opened so importing then saving does not silently drop platform data.
    lorebookId:   form.lorebookId || undefined,
    image:        fromLookDraft(form.image),
    referenceImages: form.referenceImages.length ? form.referenceImages : undefined,
    // Both switches off still keeps their calls, timing and limits, for when you turn them back on
    contact:      form.contact.photos || form.contact.voiceNotes || form.contact.canContact || source?.contact ? form.contact : undefined,
    voice:        form.voice && (form.voice.sample || form.voice.demo) ? form.voice : undefined,
    characterVersion: source?.characterVersion,
    cardExtensions:   source?.cardExtensions,
  };
}

// ─── Inner form ───────────────────────────────────────────────────────────────
// Mounted fresh per dialog open (keyed by target id), so useState initialisers
// seed the form without any set-state-in-effect.

function EditorForm({ editing, draft, closeRef }: { editing: Character | null; draft: Partial<Character> | null; closeRef: CloseRelay }) {
  const { addCharacter, updateCharacter, deleteCharacter, lorebooks, chats } = useFableStore();
  const usedByChats = editing ? chatsUsingCharacter(chats, editing.id) : 0;
  const { closeCharacterEditor } = useUiStore();

  // As it was when opened: the row can change underneath (an agent, another device)
  const [opened]                          = useState(editing ?? draft);
  const [initial]                         = useState<FormState>(() => toFormState(opened));
  const [form, setForm]                   = useState<FormState>(initial);
  // An imported draft is unsaved by definition: closing it would lose the import
  const dirty = !!draft && !editing ? true : JSON.stringify(form) !== JSON.stringify(initial);
  const guard = useDiscardGuard(dirty, closeCharacterEditor, closeRef);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // What the AI writes from: the idea typed at the top, and everything filled in so far
  const [idea, setIdea] = useState("");
  const written: WrittenSoFar = {
    name: form.name, description: form.description, personality: form.personality, scenario: form.scenario,
    first_mes: form.firstMessage, mes_example: form.exampleDialogue,
  };
  const ai = { idea, written };

  const set = (key: TextKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const setGreetings = (change: (all: string[]) => string[]) =>
    setForm((f) => ({ ...f, alternateGreetings: change(f.alternateGreetings) }));

  /**
   * Apply sorted text to the form. Never destroys: a field already filled in gets
   * the new text added after it; the name is only taken when there is none.
   */
  const applyQuickImport = ({ fields, tags }: QuickImportResult) => {
    setForm((f) => {
      const next = { ...f };
      const add = (key: TextKey, value: string | undefined) => {
        if (!value?.trim()) return;
        next[key] = next[key].trim() ? `${next[key].trim()}\n\n${value.trim()}` : value.trim();
      };
      if (!next.name.trim() && fields.name) next.name = fields.name.trim();
      add("description", fields.description);
      add("personality", fields.personality);
      add("scenario", fields.scenario);
      add("firstMessage", fields.first_mes);
      add("exampleDialogue", fields.mes_example);
      add("creator", fields.creator);
      add("creatorNotes", fields.creator_notes);
      const have = next.tags.split(",").map((t) => t.trim()).filter(Boolean);
      const merged = [...have, ...tags.filter((t) => !have.some((h) => h.toLowerCase() === t.toLowerCase()))];
      next.tags = merged.join(", ");
      return next;
    });
  };

  const handleSave = () => {
    const data = toCharacterData(form, opened);
    // Only what you changed here, so changes made elsewhere meanwhile stand
    if (editing) updateCharacter(editing.id, changedFields(toCharacterData(initial, opened), data));
    else addCharacter(data);
    closeCharacterEditor();
  };

  const handleDelete = () => {
    if (!editing) return;
    deleteCharacter(editing.id);
    closeCharacterEditor();
  };

  return (
    <>
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-[var(--border)] px-5 py-4">
        <Avatar name={form.name || "?"} src={form.avatar.trim() || undefined} size="md" />
        <DialogTitle>{editing ? `Edit ${editing.name}` : "New Character"}</DialogTitle>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <WriteWithAi idea={idea} onIdea={setIdea} written={written} onApply={applyQuickImport} />
        <QuickImportPanel onApply={applyQuickImport} />

        <Field label="Name">
          <Input value={form.name} onChange={set("name")} placeholder="June Okafor" autoFocus />
        </Field>

        <AvatarPicker
          name={form.name}
          value={form.avatar}
          onChange={(avatar) => setForm((f) => ({ ...f, avatar }))}
          onGenerate={() => generatePortrait({ name: form.name, image: fromLookDraft(form.image), avatar: form.avatar || undefined, referenceImages: form.referenceImages })}
        />

        <Field label="Tags" hint="comma-separated">
          <Input value={form.tags} onChange={set("tags")} placeholder="cyberpunk, mercenary, male" />
        </Field>

        <AiTextField label="Description" hint="who they are — injected into every prompt" field="description" rows={3} {...ai}
          value={form.description} onChange={(v) => setForm((f) => ({ ...f, description: v }))}
          placeholder="A grizzled mercenary with a sharp wit and a code of honor…" />

        <AiTextField label="Personality" hint="optional" field="personality" rows={2} {...ai}
          value={form.personality} onChange={(v) => setForm((f) => ({ ...f, personality: v }))}
          placeholder="Sarcastic, loyal, world-weary but optimistic underneath." />

        <AiTextField label="Scenario" hint="optional — the current situation" field="scenario" rows={2} {...ai}
          value={form.scenario} onChange={(v) => setForm((f) => ({ ...f, scenario: v }))}
          placeholder="Hiding out in a safehouse after a job went sideways." />

        <AiTextField label="First message" hint="optional — greets you when a chat starts" field="first_mes" rows={3} {...ai}
          value={form.firstMessage} onChange={(v) => setForm((f) => ({ ...f, firstMessage: v }))}
          placeholder="*looks up from cleaning a pistol* You're late." />

        <Field label="Lorebook" hint="this character's world — exported inside their card">
          <select
            value={form.lorebookId}
            onChange={(e) => setForm((f) => ({ ...f, lorebookId: e.target.value }))}
            className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--purple)]"
          >
            <option value="">None</option>
            {lorebooks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>

        <ImageLookFields value={form.image} onChange={(image) => setForm((f) => ({ ...f, image }))} who={form.name.trim() || "them"} open={form.referenceImages.length > 0}
          describe={() => [form.description, form.personality].filter((t) => t.trim()).join("\n\n")}>
          <ReferencePictures value={form.referenceImages} onChange={(referenceImages) => setForm((f) => ({ ...f, referenceImages }))}
            avatar={form.avatar} who={form.name.trim() || "them"} />
        </ImageLookFields>

        <VoiceFields value={form.voice} onChange={(voice) => setForm((f) => ({ ...f, voice }))} who={form.name.trim() || "them"} />

        <ContactFields value={form.contact} onChange={(contact) => setForm((f) => ({ ...f, contact }))} who={form.name.trim() || "they"} />

        <details className="rounded-lg border border-[var(--border)] px-3 py-2">
          <summary className="cursor-pointer select-none text-xs font-medium text-[var(--foreground)]">
            Card details <span className="font-normal text-[var(--muted-fg)]">— the rest of the character-card format</span>
          </summary>
          <div className="mt-3 space-y-4">
            <AiTextField label="Example dialogue" hint="how they speak — separate exchanges with <START>" field="mes_example" rows={4} {...ai}
              value={form.exampleDialogue} onChange={(v) => setForm((f) => ({ ...f, exampleDialogue: v }))}
              placeholder={"<START>\n{{user}}: Where were you?\n{{char}}: *shrugs* Around."} />
            <Field label="System prompt" hint="the card's own instructions to the model">
              <Textarea value={form.systemPrompt} onChange={set("systemPrompt")} rows={3} />
            </Field>
            <Field label="Post-history instructions" hint="a reminder placed near the end of the prompt">
              <Textarea value={form.postHistoryInstructions} onChange={set("postHistoryInstructions")} rows={2} />
            </Field>
            <div>
              <span className="text-xs font-medium text-[var(--foreground)]">Alternate greetings</span>
              <span className="ml-1.5 text-[11px] text-[var(--muted-fg)]">other ways a chat can open</span>
              <div className="mt-1 space-y-2">
                {form.alternateGreetings.map((g, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <Textarea value={g} rows={3} aria-label={`Alternate greeting ${i + 1}`} className="flex-1"
                      onChange={(e) => setGreetings((all) => all.map((x, j) => (j === i ? e.target.value : x)))} />
                    <Button type="button" variant="ghost" size="sm" aria-label={`Remove alternate greeting ${i + 1}`}
                      onClick={() => setGreetings((all) => all.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={() => setGreetings((all) => [...all, ""])}>Add a greeting</Button>
              </div>
            </div>
            <Field label="Creator" hint="credited in exported cards">
              <Input value={form.creator} onChange={set("creator")} />
            </Field>
            <Field label="Creator notes" hint="shown to people who download the card, never sent to the model">
              <Textarea value={form.creatorNotes} onChange={set("creatorNotes")} rows={2} />
            </Field>
            <p className="text-[11px] text-[var(--muted-fg)]">
              <code>{"{{char}}"}</code> and <code>{"{{user}}"}</code> are filled in with the character&apos;s name and your persona.
            </p>
          </div>
        </details>
      </div>

      {/* Footer */}
      <div className="flex items-center gap-2 border-t border-[var(--border)] px-5 py-3">
        {guard.confirming ? <DiscardBar onDiscard={guard.discard} onKeep={guard.keepEditing} /> : <>
        {editing && (
          confirmDelete ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-red-600">
                Delete permanently?
                {usedByChats > 0 && (
                  <> {plural(usedByChats, "chat")} use{usedByChats === 1 ? "s" : ""} {editing?.name}. They will stay, but
                  can&apos;t continue until you restore this character, and their memory stays with them.</>
                )}
              </span>
              <Button variant="outline" size="sm" className="border-red-300 text-red-600 hover:bg-red-50" onClick={handleDelete}>
                Yes, delete
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="ghost" size="sm" className="text-red-500 hover:bg-red-50" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="mr-1 h-3 w-3" />
              Delete
            </Button>
          )
        )}
        <div className="flex-1" />
        <Button variant="outline" size="sm" onClick={guard.attemptClose}>
          Cancel
        </Button>
        <Button variant="purple" size="sm" onClick={handleSave} disabled={!form.name.trim()}>
          {editing ? "Save changes" : "Create character"}
        </Button>
        </>}
      </div>
    </>
  );
}

// ─── Dialog shell ─────────────────────────────────────────────────────────────

export function CharacterEditorDialog() {
  const { characters } = useFableStore();
  const { characterEditorOpen, characterEditorId, characterEditorDraft, closeCharacterEditor } = useUiStore();

  const editing = characters.find((c) => c.id === characterEditorId) ?? null;
  // Escape / outside-click ask the form, which knows whether there is anything to lose
  const closeRef = useRef<(() => void) | null>(null);

  return (
    <Dialog open={characterEditorOpen} onOpenChange={(open) => { if (!open) (closeRef.current ?? closeCharacterEditor)(); }}>
      <DialogContent aria-describedby={undefined}>
        <EditorForm
          // Draft identity must be part of the key: dropping card B while
          // reviewing card A keeps the dialog open in create mode, and a bare
          // "new" key silently ignored the fresh draft.
          key={characterEditorId ?? `new-${characterEditorDraft?.name ?? ""}-${characterEditorDraft?.description?.length ?? 0}-${characterEditorDraft?.avatar ?? ""}`}
          editing={editing}
          draft={characterEditorDraft}
          closeRef={closeRef}
        />
      </DialogContent>
    </Dialog>
  );
}
