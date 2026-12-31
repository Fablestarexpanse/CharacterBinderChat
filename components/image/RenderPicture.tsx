"use client";

import { clipExt } from "@/lib/media/renders";
import type { ImageJob } from "@/lib/types";

/** One render filling its tile: a still, or a clip's first frame. With `onClick` it is a button, so the keyboard reaches it. */
export function RenderPicture({ url, kind, alt, title, onClick }: {
  url: string; kind?: ImageJob["kind"]; alt: string; title?: string; onClick?: () => void;
}) {
  const fill = "block h-full w-full object-cover";
  const picture = clipExt(url, kind)
    ? <video src={url} muted playsInline preload="metadata" aria-label={alt || undefined} className={fill} />
    // eslint-disable-next-line @next/next/no-img-element -- local ComfyUI output
    : <img src={url} alt={alt} className={fill} />;
  if (!onClick) return picture;
  return (
    <button type="button" onClick={onClick} title={title}
      className="block h-full w-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--purple)]">
      {picture}
    </button>
  );
}
