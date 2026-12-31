"use client";

import { useRef, useState } from "react";
import { useDiscardGuard, DiscardBar, type CloseRelay } from "@/components/ui/discardGuard";
import { useFableStore } from "@/lib/store";
import type { Persona } from "@/lib/types";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { AvatarPicker } from "@/components/ui/AvatarPicker";
import { Trash2 } from "lucide-react";
import { Field } from "@/components/ui/field";
import { ImageLookFields, toLookDraft, fromLookDraft } from "@/components/characters/ImageLookFields";
import { generatePortrait } from "@/lib/chat/portrait";
import { changedFields } from "@/lib/store/changedFields";
import { VoiceFields } from "@/components/characters/VoiceFields";
import type { CharacterVoice } from "@/lib/media/voice";
import { ReferencePictures } from "@/components/characters/ReferencePictures";

// ─── Inner form (mounted fresh per open, keyed by target id) ─────────────────

function EditorForm({
  editing,
  onClose,
  closeRef,
}: {
  editing: Persona | null;
  onClose: () => void;
  closeRef: CloseRelay;
}) {
  const { addPersona, updatePersona, deletePersona } = useFableStore();

  const [name,        setName]        = useState(editing?.name ?? "");
  const [avatar,      setAvatar]      = useState(editing?.avatar ?? "");
  // As it was when opened: only what you change is saved over it
  const [opened]                      = useState(editing);
  const [description, setDescription] = useState(editing?.description ?? "");
  const [initialLook]                 = useState(() => toLookDraft(editing?.image));
  const [look,        setLook]        = useState(initialLook);
  const [refs,        setRefs]        = useState<string[]>(editing?.referenceImages ?? []);
  const [voice,       setVoice]       = useState<CharacterVoice | undefined>(editing?.voice);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dirty = name !== (editing?.name ?? "") || avatar !== (editing?.avatar ?? "") || description !== (editing?.description ?? "")
    || JSON.stringify(look) !== JSON.stringify(initialLook)
    || JSON.stringify(refs) !== JSON.stringify(editing?.referenceImages ?? [])
    || JSON.stringify(voice ?? null) !== JSON.stringify(editing?.voice ?? null);
  const guard = useDiscardGuard(dirty, onClose, closeRef);

  const handleSave = () => {
    const data = {
      name:        name.trim(),
      avatar:      avatar.trim() || undefined,
      description: description.trim(),
      image:       fromLookDraft(look),
      referenceImages: refs.length ? refs : undefined,
      voice:       voice && (voice.sample || voice.demo) ? voice : undefined,
    };
    if (editing) updatePersona(editing.id, changedFields({
      ...opened, image: fromLookDraft(initialLook),
      name: (opened?.name ?? "").trim(), avatar: opened?.avatar?.trim() || undefined, description: (opened?.description ?? "").trim(),
      referenceImages: opened?.referenceImages?.length ? opened.referenceImages : undefined,
    } as typeof data, data));
    else addPersona(data);
    onClose();
  };

  const handleDelete = () => {
    if (!editing) return;
    deletePersona(editing.id);
    onClose();
  };

  return (
    <>
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-[var(--border)] px-5 py-4">
        <Avatar name={name || "?"} src={avatar.trim() || undefined} size="md" />
        <DialogTitle>{editing ? `Edit ${editing.name}` : "New Persona"}</DialogTitle>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <Field label="Name" hint="how characters address you">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nora Vale" autoFocus />
        </Field>

        <AvatarPicker name={name} value={avatar} onChange={setAvatar}
          onGenerate={() => generatePortrait({ name, image: fromLookDraft(look), avatar: avatar || undefined, referenceImages: refs })} />

        <Field label="Description" hint="who you are in the story — appearance, role, backstory">
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            placeholder="A freelance courier working the lower city. Quick on her feet, slow to trust…"
          />
        </Field>
        <ImageLookFields value={look} onChange={setLook} who={name.trim() || "you"} open={refs.length > 0} describe={() => description}>
          <ReferencePictures value={refs} onChange={setRefs} avatar={avatar} who={name.trim() || "you"} />
        </ImageLookFields>
        <VoiceFields value={voice} onChange={setVoice} who={name.trim() || "you"} />
      </div>

      {/* Footer */}
      <div className="flex items-center gap-2 border-t border-[var(--border)] px-5 py-3">
        {guard.confirming ? <DiscardBar onDiscard={guard.discard} onKeep={guard.keepEditing} /> : <>
        {editing && (
          confirmDelete ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-red-600">Delete permanently?</span>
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
        <Button variant="purple" size="sm" onClick={handleSave} disabled={!name.trim()}>
          {editing ? "Save changes" : "Create persona"}
        </Button>
        </>}
      </div>
    </>
  );
}

// ─── Dialog shell (controlled by the parent) ─────────────────────────────────

export function PersonaEditorDialog({
  open,
  personaId,
  onClose,
}: {
  open: boolean;
  personaId: string | null;
  onClose: () => void;
}) {
  const { personas } = useFableStore();
  const editing = personas.find((p) => p.id === personaId) ?? null;
  const closeRef = useRef<(() => void) | null>(null);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) (closeRef.current ?? onClose)(); }}>
      <DialogContent aria-describedby={undefined}>
        <EditorForm key={personaId ?? "new"} editing={editing} onClose={onClose} closeRef={closeRef} />
      </DialogContent>
    </Dialog>
  );
}
