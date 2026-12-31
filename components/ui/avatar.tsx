"use client";

import { useEffect, useState } from "react";
import { cn, getInitials } from "@/lib/utils";
import { sizedSrc } from "@/lib/chat/assets";

interface AvatarProps {
  name: string;
  src?: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

/** CSS pixel size of each avatar, for asking the server for a copy no bigger than needed */
const pixelMap = { xs: 24, sm: 32, md: 40, lg: 64 } as const;

/** Tries again after 6, 18, 54 and 162 seconds, then the initials stay */
const MAX_TRIES = 4;

const sizeMap = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-16 w-16 text-xl",
};

export function Avatar({ name, src, size = "md", className }: AvatarProps) {
  const sizeClass = sizeMap[size];
  // A missing image falls back to initials rather than collapsing to blank
  // space — character cards often reference avatars that aren't present.
  // It is tried again a few times: the server may only have been restarting.
  const [failure, setFailure] = useState<{ src: string; tries: number; waiting: boolean } | null>(null);
  const failed = !!src && failure?.src === src && failure.waiting;
  useEffect(() => {
    if (!failure?.waiting || failure.tries > MAX_TRIES) return;
    const timer = setTimeout(() => setFailure((f) => f && { ...f, waiting: false }), 2000 * 3 ** failure.tries);
    return () => clearTimeout(timer);
  }, [failure]);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={sizedSrc(src, pixelMap[size])}
        alt={name}
        className={cn("rounded-full object-cover flex-shrink-0", sizeClass, className)}
        onError={() => setFailure({ src, tries: (failure?.src === src ? failure.tries : 0) + 1, waiting: true })}
      />
    );
  }

  return (
    <div
      className={cn(
        "rounded-full bg-[var(--purple-light)] text-[var(--purple-fg)] font-semibold flex items-center justify-center flex-shrink-0 select-none",
        sizeClass,
        className
      )}
    >
      {getInitials(name)}
    </div>
  );
}
