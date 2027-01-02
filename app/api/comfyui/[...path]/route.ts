import { NextRequest } from "next/server";
import { parseProviderBase } from "@/lib/llm/callers";
import { badRequest, guardPassThrough, passThroughHeaders } from "@/lib/api/server";
import { getStore } from "@/lib/db";
import { cleanProviderPrefs } from "@/lib/settings/providerPrefs";

/** The ComfyUI address kept in Settings (the server's copy), or the usual one on this computer */
function savedComfyBase(): string | null {
  let saved: string | undefined;
  try { saved = cleanProviderPrefs(JSON.parse(getStore().getKv("providers:settings") ?? "null"))?.comfyui.baseUrl; } catch { /* none saved */ }
  return parseProviderBase(saved || "http://127.0.0.1:8188");
}

export const dynamic = "force-dynamic";

// Same-origin proxy to the user's ComfyUI instance. ComfyUI doesn't send CORS
// headers unless launched with --enable-cors-header, so the browser can't call
// it directly — but this server process can. The client passes the configured
// base URL as ?base=…; everything else is forwarded verbatim.
/** Bases already reported as not running, so a stopped ComfyUI is logged once, not on every poll */
const downBases = new Set<string>();

async function proxy(
  req: NextRequest,
  params: Promise<{ path: string[] }>
): Promise<Response> {
  const denied = guardPassThrough(req);
  if (denied) return denied;
  const { path } = await params;

  // Through the same guard the LLM routes use, rather than a second hand-rolled
  // copy of it — and using its parsed result, so the string that reaches fetch
  // is the one that was checked.
  const base = parseProviderBase(
    req.nextUrl.searchParams.get("base") ?? "http://127.0.0.1:8188");
  if (!base) {
    return badRequest("base must be an http(s) URL");
  }
  // Opened to other devices with a password, this route would reach anything this computer can.
  // There it forwards only to the ComfyUI address saved in Settings.
  if (process.env.FABLE_PASSWORD && base !== savedComfyBase()) {
    return Response.json({ ok: false, error: "That is not the ComfyUI address saved in Settings." }, { status: 403 });
  }

  const search = new URLSearchParams(req.nextUrl.searchParams);
  search.delete("base");
  const query = search.size > 0 ? `?${search}` : "";
  const target = `${base}/${path.map(encodeURIComponent).join("/")}${query}`;

  try {
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const res = await fetch(target, {
      method: req.method,
      headers: hasBody
        ? { "Content-Type": req.headers.get("Content-Type") ?? "application/json" }
        : undefined,
      body: hasBody ? await req.arrayBuffer() : undefined,
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    // Buffer the body before responding: streaming it kept the timeout signal
    // armed, which could abort a large /view image mid-transfer past the
    // catch block. Local transfers finish well within the window.
    const body = await res.arrayBuffer();
    downBases.delete(base);
    return new Response(body, {
      status: res.status,
      headers: passThroughHeaders(res.headers.get("Content-Type")),
    });
  } catch (err) {
    // ComfyUI simply not running is reported once per base until it answers
    // again: the app polls it, and a stack trace per poll buried everything
    // else in the server log. Anything else is logged in full.
    const refused = (err as { cause?: { code?: string } })?.cause?.code === "ECONNREFUSED";
    if (!refused) console.error("[comfyui-proxy]", req.method, base, err);
    else if (!downBases.has(base)) { downBases.add(base); console.warn(`[comfyui-proxy] ComfyUI is not running at ${base} (said once until it answers again)`); }
    return Response.json(
      { ok: false, error: `ComfyUI unreachable at ${base}: ${err instanceof Error ? err.message : String(err)}` },
      { status: 502 }
    );
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxy(req, ctx.params);
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return proxy(req, ctx.params);
}
