import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { checkAccess, GuessLimit } from "@/lib/security/access";

const guesses = new GuessLimit();

// Runs before every request. The rules live in lib/security/access.ts so they
// can be tested without a server; this only adapts them to Next.

export async function proxy(request: NextRequest) {
  const guessing = !!process.env.FABLE_PASSWORD && !!request.headers.get("authorization");
  if (guessing && guesses.full(Date.now())) {
    return Response.json({ ok: false, error: "Too many wrong passwords. Wait a few seconds and try again." }, { status: 429, headers: { "Retry-After": "10" } });
  }
  const decision = checkAccess({
    method:        request.method,
    host:          request.headers.get("host"),
    origin:        request.headers.get("origin"),
    secFetchSite:  request.headers.get("sec-fetch-site"),
    path:          request.nextUrl.pathname,
    authorization: request.headers.get("authorization"),
    password:      process.env.FABLE_PASSWORD || undefined,
  });
  if (decision.allow) return NextResponse.next();
  // A wrong password (not a missing one): its answer takes its turn
  if (guessing && decision.status === 401) await new Promise((r) => setTimeout(r, guesses.wait(Date.now())));

  return Response.json(
    { ok: false, error: decision.message },
    {
      status: decision.status,
      headers: decision.challenge ? { "WWW-Authenticate": 'Basic realm="FableChat", charset="UTF-8"' } : undefined,
    },
  );
}

export const config = {
  // Everything except Next's static assets, which carry no data
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
