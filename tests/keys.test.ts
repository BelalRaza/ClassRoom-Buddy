/**
 * Run: npm test
 * The Gemini key pool: sticky pointer per model, fallback on 429, wrap-around, real cool-offs.
 */
process.env.GEMINI_API_KEY = "k1";
process.env.GEMINI_API_KEYS = "k2,k3,k4,k5,k6,k7,k8,k9";

import { keysFor, markOk, markLimited, coolOffMs, msUntilPacificMidnight, currentKeyIndex, resetKeyPool } from "../lib/keys";

let pass = 0, fail = 0;
function expect(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra !== undefined ? JSON.stringify(extra) : ""); }
}
const first = (m: string, now: number) => keysFor(m, now)[0]?.i;
const perMinute = (secs: number) => ({ error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: `${secs}s` }] } });
const perDay = { error: { details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } };
const T0 = Date.parse("2026-12-17T21:48:00Z"); // 03:18 IST = 13:48 Pacific

console.log("sticky pointer");
resetKeyPool();
expect("starts on key 1", first("tts", T0) === 0);
markOk(0, "tts");
expect("stays on key 1 while it works", first("tts", T0 + 1000) === 0 && first("tts", T0 + 2000) === 0);
expect("tries every key in order after it", keysFor("tts", T0).map((k) => k.i).join() === "0,1,2,3,4,5,6,7,8");

console.log("fallback on a used-up key");
markLimited(0, "tts", perMinute(37), T0);
expect("key 1 used up → pointer moves to key 2", currentKeyIndex("tts") === 1 && first("tts", T0) === 1);
expect("key 1 is not offered while cooling off", !keysFor("tts", T0).some((k) => k.i === 0));
expect("other models keep their own pointer (text still on key 1)", first("text", T0) === 0);
expect("key 1 comes back after its 37 s, but last in line", keysFor("tts", T0 + 40_000).map((k) => k.i).join() === "1,2,3,4,5,6,7,8,0");

console.log("wrap-around");
resetKeyPool();
for (let i = 0; i < 9; i++) markLimited(i, "tts", perMinute(30), T0);
expect("all 9 used up → nothing to offer right now", keysFor("tts", T0).length === 0);
expect("after key 9 the pointer wraps back to key 1", currentKeyIndex("tts") === 0);
expect("once the minute passes, starts again from key 1", first("tts", T0 + 32_000) === 0);

console.log("per-day limits");
resetKeyPool();
markLimited(0, "tts", perDay, T0);
expect("per-day limit: still skipped an hour later", !keysFor("tts", T0 + 3600_000).some((k) => k.i === 0));
expect("per-day limit: back after Google's reset", keysFor("tts", T0 + msUntilPacificMidnight(T0) + 1000).some((k) => k.i === 0));
expect("03:18 IST → 10 h 12 min to the reset at 13:30 IST", msUntilPacificMidnight(T0) === (10 * 60 + 12) * 60_000, msUntilPacificMidnight(T0) / 60_000);
expect("unknown 429 → wait one minute", coolOffMs({}) === 60_000);
expect("per-minute uses Google's retry delay", coolOffMs(perMinute(12.5)) === 13_500);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
