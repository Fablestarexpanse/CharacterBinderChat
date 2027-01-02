// A folder FableChat is told to install into, run programs from or copy files to must be
// on this computer. A network share (\\host\share, //host/share) or a device path (\\?\…)
// is refused: merely touching one makes Windows sign in to that host, and a program found
// there is somebody else's. Pure, no filesystem: the callers create and check the folder.
import path from "node:path";

/** Why `raw` may not be used as a local folder, or null when it may */
export function localFolderError(raw: string): string | null {
  const p = raw.trim();
  if (!p || !path.isAbsolute(p)) return "Use a full folder path.";
  if (/^[\\/]{2}/.test(p)) return "Use a folder on this computer, not a network share.";
  return null;
}
