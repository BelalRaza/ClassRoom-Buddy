/**
 * Abuse protection for a public demo running on free keys: a small per-IP
 * rate limit (best effort, in memory per server instance) and size caps.
 */
const hits = new Map<string, number[]>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = Number(process.env.RATE_LIMIT_PER_10MIN ?? 40);

export function rateLimited(req: Request): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > MAX_PER_WINDOW;
}

export function jsonError(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return Response.json({ error: message, ...extra }, { status });
}

export function cleanLines(x: unknown, max = 30): string[] {
  return Array.isArray(x) ? x.map((s) => String(s).slice(0, 300)).filter((s) => s.trim()).slice(0, max) : [];
}
