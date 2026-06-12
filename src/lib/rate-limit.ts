// Simple in-memory rate limiter to slow down abuse.
//
// LIMITATION: On Vercel each serverless function instance has its own memory,
// so a coordinated attacker could spread requests across instances. For a
// portfolio demo this is acceptable — Gemini's own 15 req/min hard limit acts
// as a backstop. For production, swap this for Upstash Redis or Vercel KV.

const lastSeen = new Map<string, number>();
const MIN_GAP_MS = 2000; // 2 seconds between requests from the same IP
const CLEANUP_AFTER_MS = 60_000;

// Periodically prune stale entries so the Map doesn't grow unbounded.
setInterval(() => {
  const cutoff = Date.now() - CLEANUP_AFTER_MS;
  for (const [ip, ts] of lastSeen) {
    if (ts < cutoff) lastSeen.delete(ip);
  }
}, CLEANUP_AFTER_MS).unref?.();

export function checkRateLimit(ip: string): { ok: boolean; retryAfterMs?: number } {
  const now = Date.now();
  const last = lastSeen.get(ip) ?? 0;
  const gap = now - last;
  if (gap < MIN_GAP_MS) {
    return { ok: false, retryAfterMs: MIN_GAP_MS - gap };
  }
  lastSeen.set(ip, now);
  return { ok: true };
}
