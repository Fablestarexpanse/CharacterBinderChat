import { NextRequest } from "next/server";
import { guardPassThrough, passThroughHeaders, badRequest } from "@/lib/api/server";
import { readJsonCapped } from "@/lib/server/assets";
import { parseProviderBase } from "@/lib/llm/callers";

export const dynamic = "force-dynamic";

// ─── /api/lmstudio/v1/* ───────────────────────────────────────────────────────
// Same-origin way to the user's LM Studio. Its server refuses web pages unless
// "Enable CORS" is switched on (off by default), so a page asking it directly saw
// "offline" and no models while it was running. This server can ask. Only the three
// calls the app makes are passed on, to the address given as ?base=…; a reply is
// streamed through as it comes, and Stop in the page stops it in LM Studio too.

const ALLOWED: Record<string, string> = { "v1/models": "GET", "api/v0/models": "GET", "v1/chat/completions": "POST" };

async function proxy(req: NextRequest, params: Promise<{ path: string[] }>): Promise<Response> {
  const denied = guardPassThrough(req);
  if (denied) return denied;
  const path = (await params).path.join("/");
  if (ALLOWED[path] !== req.method) return Response.json({ ok: false, error: "not an LM Studio call FableChat makes" }, { status: 404 });
  const base = parseProviderBase(req.nextUrl.searchParams.get("base") ?? "http://127.0.0.1:1234");
  if (!base) return badRequest("base must be an http(s) URL");

  let body: string | undefined;
  if (req.method === "POST") {
    const json = await readJsonCapped(req, 8 * 1024 * 1024, "the request").catch(() => null);
    if (!json) return badRequest("the body must be JSON");
    body = JSON.stringify(json);
  }
  try {
    const res = await fetch(`${base}/${path}`, {
      method: req.method, body, headers: body ? { "Content-Type": "application/json" } : undefined,
      signal: req.method === "GET" ? AbortSignal.any([req.signal, AbortSignal.timeout(4000)]) : req.signal,
      cache: "no-store", redirect: "error",
    });
    return new Response(res.body, {
      status: res.status,
      headers: passThroughHeaders(res.headers.get("Content-Type")),
    });
  } catch {
    // Not running is the usual reason, and the page asks every few seconds: no log
    return Response.json({ ok: false, error: `LM Studio is not answering at ${base}` }, { status: 502 });
  }
}

export const GET = (req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) => proxy(req, ctx.params);
export const POST = (req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) => proxy(req, ctx.params);
