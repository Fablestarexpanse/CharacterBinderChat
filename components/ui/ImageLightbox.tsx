"use client";

// ─── Image lightbox ───────────────────────────────────────────────────────────
// In-app full-size image viewer. Clicking a generated image used to
// window.open the raw file, which navigated away from the chat with no way
// back — this overlays instead: Esc, the X, or clicking outside returns to
// exactly where you were.

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { downloadFromUrl } from "@/lib/utils";
import { clipExt } from "@/lib/media/renders";

export function ImageLightbox({
  url,
  filename,
  onClose,
}: {
  url: string | null;
  filename: string;
  onClose: () => void;
}) {
  const handleDownload = () => {
    if (!url) return;
    downloadFromUrl(url, filename);
  };

  return (
    <Dialog open={url !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[92vw] w-auto p-3" aria-describedby={undefined}>
        <DialogTitle className="sr-only">Generated image</DialogTitle>
        {url && clipExt(filename) && (
          <video src={url} controls autoPlay playsInline aria-label="Clip, full size" className="max-h-[80vh] max-w-full rounded-lg" />
        )}
        {url && !clipExt(filename) && (
          // eslint-disable-next-line @next/next/no-img-element -- local ComfyUI output
          <img
            src={url}
            alt="Generated image, full size"
            className="max-h-[80vh] max-w-full rounded-lg object-contain"
          />
        )}
        <div className="flex justify-end mt-2">
          <Button variant="outline" size="sm" onClick={handleDownload}>
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Download
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
