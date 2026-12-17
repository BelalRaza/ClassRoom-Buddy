/**
 * Gemini key pool: GEMINI_API_KEY plus an optional comma-separated GEMINI_API_KEYS, each from
 * its own Google project with its own free-tier quota.
 *
 * Sticky fallback with a pointer PER MODEL (a project's quota is counted per model, so key 3 can
 * be out of voice quota and still have text quota):
 *   - keep using the key the pointer is on;
 *   - when it answers 429, move the pointer to the next key and try that at once;
 *   - after the last key, wrap around to the first.
 * A key that hit a limit is skipped only until that limit resets, read from Google's own error:
 * a per-minute limit for its retry delay (seconds), a per-day limit until midnight Pacific.
 */
const pointer = new Map<string, number>(); // model -> index of the key currently in use
const until = new Map<string, number>(); // `${index}|${model}` -> skip this key until (epoch ms)

export function geminiKeys(): string[] {
  const all = [process.env.GEMINI_API_KEY ?? "", ...(process.env.GEMINI_API_KEYS ?? "").split(",")]
    .map((k) => k.trim())
    .filter(Boolean);
  return [...new Set(all)];
}

/** Keys to try for this model: the pointer's key first, then onwards with wrap-around, skipping cooled keys. */
export function keysFor(model: string, now = Date.now()): { key: string; i: number }[] {
  const keys = geminiKeys();
  const start = (pointer.get(model) ?? 0) % Math.max(1, keys.length);
  const out: { key: string; i: number }[] = [];
  for (let j = 0; j < keys.length; j++) {
    const i = (start + j) % keys.length;
    if ((until.get(`${i}|${model}`) ?? 0) <= now) out.push({ key: keys[i], i });
  }
  return out;
}

/** A call with key i worked: stay on it. */
export function markOk(i: number, model: string) {
  pointer.set(model, i);
}

/** Key i answered 429 for this model: skip it until its limit resets, and point at the next key. */
export function markLimited(i: number, model: string, errorBody?: unknown, now = Date.now()) {
  until.set(`${i}|${model}`, now + coolOffMs(errorBody, now));
  const n = geminiKeys().length || 1;
  if ((pointer.get(model) ?? 0) === i) pointer.set(model, (i + 1) % n);
}

/** How long a 429 lasts, from the error Google returns. Unknown → one minute, then try again. */
export function coolOffMs(errorBody: unknown, now = Date.now()): number {
  const details: any[] = (errorBody as any)?.error?.details ?? [];
  const perDay = details.some((d) => (d?.violations ?? []).some((v: any) => /PerDay/i.test(v?.quotaId ?? "")));
  if (perDay) return msUntilPacificMidnight(now);
  const delay = details.find((d) => typeof d?.retryDelay === "string")?.retryDelay as string | undefined;
  const secs = delay ? parseFloat(delay) : NaN;
  return Number.isFinite(secs) ? Math.ceil(secs * 1000) + 1000 : 60_000;
}

/** Free-tier daily quotas reset at midnight Pacific time (13:30 IST in winter). */
export function msUntilPacificMidnight(now = Date.now()): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(now))
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const elapsed = ((parts.hour % 24) * 3600 + parts.minute * 60 + parts.second) * 1000;
  return 24 * 3600 * 1000 - elapsed;
}

/** For tests and logs: where the pointer is for a model. */
export function currentKeyIndex(model: string): number {
  return pointer.get(model) ?? 0;
}

/** For tests only. */
export function resetKeyPool() {
  pointer.clear();
  until.clear();
}
