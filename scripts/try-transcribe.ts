/**
 * Transcribe from the terminal. Each file alone:   npx tsx scripts/try-transcribe.ts a.jpg b.jpg
 * Several pages of ONE answer together:           npx tsx scripts/try-transcribe.ts --pages p1.jpg p2.jpg
 */
import { readFileSync } from "fs";
for (const l of readFileSync(".env.local", "utf8").split("\n")) { const i = l.indexOf("="); if (i > 0) process.env[l.slice(0, i)] ??= l.slice(i + 1); }
import { transcribe } from "../lib/pipeline";
(async () => {
  const args = process.argv.slice(2);
  const img = (f: string) => ({ mime: "image/jpeg", base64: readFileSync(f).toString("base64") });
  const groups = args[0] === "--pages" ? [args.slice(1)] : args.map((f) => [f]);
  for (const files of groups) {
    const t = Date.now();
    const r = await transcribe(files.map(img));
    console.log(files.join(" + "), Date.now() - t, "ms via", r.llm.model, JSON.stringify(r.transcription, null, 1));
  }
})().catch((e) => console.error("FAILED", e.message, JSON.stringify(e.attempts)));
