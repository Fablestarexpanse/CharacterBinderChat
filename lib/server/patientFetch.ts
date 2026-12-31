// fetch, for answers that take longer than five minutes to begin. Node's own gives up
// after 300 s without a header, whatever the caller's time limit says, and a large model
// thinking or a long clip being spoken is silent for longer than that.

import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";

export const patientFetch = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal } = {}): Promise<Response> =>
  new Promise((resolve, reject) => {
    const fail = (e: unknown) => reject(init.signal?.aborted ? init.signal.reason : e);
    const req = (url.startsWith("https:") ? https : http).request(url, { method: init.method ?? "GET", headers: init.headers, signal: init.signal }, (res) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers.set(k, String(v));
      resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status: res.statusCode ?? 502, headers }));
    });
    req.on("error", fail);
    req.end(init.body);
  });
