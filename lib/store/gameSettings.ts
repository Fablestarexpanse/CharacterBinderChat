"use client";

// Game options for this browser (Settings → Game): dice today, the game master
// later. A preference like the theme, not story data, so not synced. Everything
// here is off until switched on.

import { create } from "zustand";
import { persist } from "zustand/middleware";

export const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;

interface GameSettings {
  /** Roll [roll …] marks in a line before it is sent (lib/chat/dice.ts) */
  dice: boolean;
  /** The die a bare [roll] or /roll uses */
  defaultDie: number;
  /** Tell the model a rolled result is final (the chat.dice prompt) */
  diceNote: boolean;
  /** World events: /event starts one, and it is ended after its length (lib/chat/worldEvents.ts) */
  events: boolean;
  /** Things that may start by themselves, one a line: "a storm rolls in | 6" */
  eventList: string;
  /** About one of them every this many lines of yours; 0: never by itself */
  eventEvery: number;
  /** The narrator: /narrate has it write what happens next (lib/chat/narrator.ts) */
  narrator: boolean;
  /** It also tells an event you start with /event */
  narratorOnEvents: boolean;
  /** It speaks by itself after this many of your lines without it; 0: only when asked */
  narratorEvery: number;
  set: (patch: Partial<Omit<GameSettings, "set">>) => void;
}

export const useGameSettings = create<GameSettings>()(
  persist(
    (set) => ({ dice: false, defaultDie: 20, diceNote: true, events: false, eventList: "", eventEvery: 0, narrator: false, narratorOnEvents: true, narratorEvery: 0, set: (patch) => set(patch) }),
    { name: "fablechat-game-settings", partialize: (s) => ({ dice: s.dice, defaultDie: s.defaultDie, diceNote: s.diceNote, events: s.events, eventList: s.eventList, eventEvery: s.eventEvery, narrator: s.narrator, narratorOnEvents: s.narratorOnEvents, narratorEvery: s.narratorEvery }) }
  )
);
