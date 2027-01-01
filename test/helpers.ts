import { Wowlette, type WowletteOptions } from "../src/index.js";

export interface Recorded {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export type Reply = { status?: number; body?: unknown; headers?: Record<string, string>; bytes?: Uint8Array } | Error;

/** A fetch that records every request and answers from a queue. */
export function fakeFetch(replies: Reply[]) {
  const calls: Recorded[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));
    let body: unknown;
    if (typeof init?.body === "string") {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    calls.push({ url, method: init?.method ?? "GET", headers, body });
    const reply = replies.shift();
    if (!reply) throw new Error(`unexpected request ${init?.method} ${url}`);
    if (reply instanceof Error) throw reply;
    if (reply.bytes) return new Response(reply.bytes as unknown as BodyInit, { status: reply.status ?? 200, headers: { "content-type": "application/vnd.apple.pkpass", ...reply.headers } });
    const status = reply.status ?? 200;
    const text = reply.body === undefined ? "" : typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    // A Response may not carry a body with 204/205/304.
    return new Response([204, 205, 304].includes(status) ? null : text, { status, headers: { "content-type": "application/json", ...reply.headers } });
  };
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

export function client(replies: Reply[], opts: Partial<WowletteOptions> = {}) {
  const f = fakeFetch(replies);
  const wowlette = new Wowlette({ apiKey: "wl_test_abc", fetch: f.fetch, maxRetries: 2, ...opts });
  return { wowlette, calls: f.calls };
}
