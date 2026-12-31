"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { joinKeys, splitKeys } from "@/lib/cards/loreKeys";

/** A list edited as "one, two, three". What you type stays as typed (a trailing comma or space too) while the list follows it. */
export function KeywordsInput({ value, onChange, ...props }: {
  value: string[]; onChange: (keys: string[]) => void; placeholder?: string; className?: string; "aria-label"?: string;
}) {
  const [text, setText] = useState("");
  const listed = joinKeys(value);
  return <Input {...props} value={joinKeys(splitKeys(text)) === listed ? text : listed}
    onChange={(e) => { setText(e.target.value); onChange(splitKeys(e.target.value)); }} />;
}
