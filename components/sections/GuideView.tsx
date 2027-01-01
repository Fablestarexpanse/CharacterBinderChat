"use client";

// ─── Start here ──────────────────────────────────────────────────────────────
// The first screen a new install shows (once; lib/guide.ts) and a sidebar entry
// after that. Each step says what it is for, whether it is done on THIS computer
// right now, and has a button that lands on the place to do it. It only reads
// state and navigates: nothing is set up from here.

import { useEffect, useState } from "react";
import { BookOpen, Check, Circle, Compass, ExternalLink } from "lucide-react";
import { useFableStore } from "@/lib/store";
import { useUiStore, type SettingsTab } from "@/lib/store/ui";
import type { SidebarSection } from "@/lib/store";
import { getJson } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { hasChatted, memoryReady, type BackgroundStatus } from "@/lib/guide";

const WIKI = "https://github.com/Fablestarexpanse/CharacterBinderChat/wiki";

function Step({ n, title, done, optional, children, action, onGo, wiki }: {
  n: number; title: string; done?: boolean | null; optional?: boolean; children: React.ReactNode;
  action: string; onGo: () => void; wiki?: string;
}) {
  return (
    <Card>
      <CardBody className="flex gap-3">
        <div className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? "bg-green-600 text-white" : "border border-[var(--border)] text-[var(--muted-fg)]"}`}>
          {done ? <Check className="h-3.5 w-3.5" /> : n}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">{title}</h2>
            <span className={`text-[11px] ${done ? "text-green-700" : "text-[var(--muted-fg)]"}`}>
              {done === undefined ? "Optional" : done === null ? "Checking…" : done ? "Ready" : optional ? "Optional, not set up" : "Not set up yet"}
            </span>
          </div>
          <div className="text-xs leading-relaxed text-[var(--muted-fg)] space-y-1.5">{children}</div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant={done ? "outline" : "default"} onClick={onGo}>{action}</Button>
            {wiki && <a className="inline-flex items-center gap-1 text-[11px] text-[var(--muted-fg)] underline" href={`${WIKI}/${wiki}`} target="_blank" rel="noreferrer">More about this<ExternalLink className="h-3 w-3" /></a>}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

const PLACES: Array<{ to: SidebarSection; name: string; what: string }> = [
  { to: "characters", name: "Library", what: "Your characters, personas (who you are), lorebooks and scenarios. Import a card by dropping the file anywhere in the window." },
  { to: "chats", name: "Chats", what: "Every conversation. Open one to carry on; the panel on its right shows the character and what they remember." },
  { to: "groups", name: "Groups", what: "Scenes with more than one character. Each only knows what was said while they were there." },
  { to: "lorebooks", name: "Lorebooks", what: "Facts about your world that are shown to the model only when their keywords come up." },
  { to: "scenarios", name: "Scenarios", what: "A setting and situation to start a chat in, apart from any one character." },
  { to: "openers", name: "First messages", what: "Saved opening lines you can start a chat with." },
  { to: "presets", name: "Presets", what: "How the model writes: length, creativity, and the other sliders." },
  { to: "image-studio", name: "Image Studio", what: "Make pictures with ComfyUI outside a chat. Gallery keeps what you made; Workflows holds the ComfyUI recipes." },
  { to: "archive", name: "Archive", what: "Chats you put away without deleting." },
  { to: "settings", name: "Settings", what: "Models, memory, pictures and voice, texts and calls, game options, the app's own prompts, and backup." },
];

export function GuideView() {
  const { setActiveSection, setSettingsTab } = useUiStore();
  const statuses = useFableStore((s) => s.providerStatuses);
  const ollamaBase = useFableStore((s) => s.providerSettings.ollama.baseUrl);
  const utility = useFableStore((s) => s.providerSettings.ollama.utilityModel);
  const personas = useFableStore((s) => s.personas);
  const activePersonaId = useFableStore((s) => s.activePersonaId);
  const characters = useFableStore((s) => s.characters);
  const chats = useFableStore((s) => s.chats);

  const [bg, setBg] = useState<{ key: string; status: BackgroundStatus | null }>({ key: "", status: null });
  useEffect(() => {
    let cancelled = false;
    void getJson<BackgroundStatus>(`/api/background?ollama=${encodeURIComponent(ollamaBase)}`)
      .then((status) => { if (!cancelled) setBg({ key: ollamaBase, status }); })
      .catch(() => { if (!cancelled) setBg({ key: ollamaBase, status: null }); });
    return () => { cancelled = true; };
  }, [ollamaBase]);

  const chat = (id: string) => statuses.find((p) => p.id === id);
  const checking = ["ollama", "lmstudio", "openrouter"].some((id) => chat(id)?.checking);
  const chatModel = ["ollama", "lmstudio", "openrouter"].map(chat).find((p) => p?.connected && p.modelLabel !== "no models" && p.modelLabel !== "no model loaded");
  const memory = bg.key === ollamaBase && bg.status ? memoryReady(bg.status, utility) : null;
  const me = personas.find((p) => p.id === activePersonaId);
  const own = characters.filter((c) => !c.id.startsWith("demo-"));
  const pictures = !!chat("comfyui")?.connected;

  const settings = (tab: SettingsTab) => () => { setSettingsTab(tab); setActiveSection("settings"); };
  const go = (s: SidebarSection) => () => setActiveSection(s);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--foreground)]"><Compass className="h-5 w-5" />Start here</h1>
          <p className="mt-1 text-sm text-[var(--muted-fg)]">
            FableChat runs on this computer and keeps everything here. It needs one thing before you can chat: a model to write the replies.
            The rest is optional, and you can come back to this page from the sidebar whenever you like.
          </p>
        </div>

        <Step n={1} title="A model to chat with" done={chatModel ? true : checking ? null : false} action="Open Chat models" onGo={settings("models")} wiki="Chat-Models">
          <p>This writes the character&apos;s replies. Use a free one on your own computer (<b>Ollama</b> or <b>LM Studio</b>: install it, download a model, leave it running) or a paid one over the internet (<b>OpenRouter</b>, with a key you paste into Settings).</p>
          <p>{chatModel ? `Found: ${chatModel.modelLabel ?? "connected"}. Pick which model a chat uses from the list at the top of that chat.` : "None is answering right now. The System box at the bottom of the sidebar shows which ones FableChat can reach."}</p>
        </Step>

        <Step n={2} title="A small model for memory" done={memory} action="Open Memory" onGo={settings("memory")} wiki="Memory">
          <p>After every reply a small free model on this computer notes what happened: facts, promises, how the character feels about you. That is what lets a character remember a long story. Your chat model is never used for it unless you allow that.</p>
          <p>{memory ? "Ready." : "Press Download there and FableChat fetches it (about 2.5 GB). Without it you can still chat, but nothing is remembered beyond what fits in view."}</p>
        </Step>

        <Step n={3} title="Who you are" done={!!me} action="Open personas" onGo={go("characters")} wiki="Characters-and-Personas">
          <p>A persona is you in the story: a name and a few lines. {me ? <>You are playing <b>{me.name}</b>. Change it in Library, Personas, or at the top of the panel beside a chat.</> : "Make one in Library, Personas, and choose Use as me."}</p>
        </Step>

        <Step n={4} title="Try the demo story" done={hasChatted(chats)} action="Open Chats" onGo={go("chats")} wiki="Getting-Started">
          <p>A new install comes with Port Ellery: June, a night radio host, has just put your call on air. Open <b>The Night Shift</b>, pick your model at the top, type a line and press Enter.</p>
          <p>The panel on the right has tabs: <b>Character</b>, <b>Core Mem</b> (mood and feelings toward you), <b>Memory</b> (facts and promises, all editable), <b>Lore</b> and <b>Images</b>. In the message box, <code>/image</code> draws the scene.</p>
        </Step>

        <Step n={5} title="Your own characters" done={own.length > 0} action="Open Library" onGo={go("characters")} wiki="Characters-and-Personas">
          <p>Press <b>New character</b> and write one, or let a model draft it from an idea (<b>Write with AI</b> in the editor). Cards from SillyTavern and other apps import by dropping the PNG or JSON file anywhere in the window. Then press <b>Chat</b> on the card.</p>
        </Step>

        <Step n={6} title="Pictures, voice, texts and calls" action="Open Media" onGo={settings("media")} wiki="Images-and-Video">
          <p>All off until you turn them on. <b>Pictures</b> need ComfyUI running on this computer{pictures ? " (found)" : ""}. <b>Voice</b> is set up from Settings, Media (a large download). Characters who <b>text and call you</b> are switched on in Settings, Contact, and then per character. <b>Dice</b>, <b>world events</b> and a <b>narrator</b> for stories played as a game are in Settings, Game.</p>
        </Step>

        <Step n={7} title="Keep your stories safe" action="Open Data & backup" onGo={settings("data")} wiki="Settings-and-Backup">
          <p>Everything lives in one file in the app&apos;s <code>data</code> folder. <b>Download full backup</b> saves a copy; Restore brings one back. Light or dark and the colours are under Settings, Appearance, and every instruction the app sends behind the scenes can be read and changed under Settings, Prompts.</p>
        </Step>

        <Card>
          <CardBody className="space-y-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--foreground)]"><BookOpen className="h-4 w-4" />What is where</h2>
            <ul className="space-y-1.5">
              {PLACES.map((p) => (
                <li key={p.name} className="flex gap-2 text-xs leading-relaxed">
                  <Circle className="mt-1.5 h-1.5 w-1.5 shrink-0 fill-current text-[var(--muted-fg)]" />
                  <span><button onClick={go(p.to)} className="cursor-pointer font-semibold text-[var(--foreground)] underline-offset-2 hover:underline">{p.name}</button><span className="text-[var(--muted-fg)]">: {p.what}</span></span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-[var(--muted-fg)]">Stuck? The <a className="underline" href={`${WIKI}/Troubleshooting`} target="_blank" rel="noreferrer">troubleshooting page</a> covers the usual problems.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
