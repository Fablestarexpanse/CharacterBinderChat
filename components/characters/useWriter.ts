"use client";

// One request to the character writer (/api/cards/write) at a time, with Stop.
// Closing the editor stops it too.

import { useEffect, useRef, useState } from "react";
import { getJson } from "@/lib/api/client";
import { useFableStore } from "@/lib/store";

export function useWriter() {
  const ps = useFableStore((s) => s.providerSettings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  /** The answer, or null when it failed (see `error`) or was stopped */
  const ask = async <T,>(body: Record<string, unknown>): Promise<T | null> => {
    running.current?.abort();
    const ctl = new AbortController();
    running.current = ctl;
    setBusy(true); setError(null);
    try {
      return await getJson<T>("/api/cards/write", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
        body: JSON.stringify({
          ...body, writer: ps.writer, ollamaBaseUrl: ps.ollama.baseUrl, lmstudioBaseUrl: ps.lmstudio.baseUrl, utilityModel: ps.ollama.utilityModel,
        }),
      });
    } catch (e) {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      if (running.current === ctl) setBusy(false);
    }
  };
  return { ask, busy, error, stop: () => running.current?.abort() };
}
