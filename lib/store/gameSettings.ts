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
  set: (patch: Partial<Pick<GameSettings, "dice" | "defaultDie" | "diceNote">>) => void;
}

export const useGameSettings = create<GameSettings>()(
  persist(
    (set) => ({ dice: false, defaultDie: 20, diceNote: true, set: (patch) => set(patch) }),
    { name: "fablechat-game-settings", partialize: ({ dice, defaultDie, diceNote }) => ({ dice, defaultDie, diceNote }) }
  )
);
