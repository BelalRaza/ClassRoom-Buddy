/** Transcribe an image from the terminal: npx tsx scripts/try-transcribe.ts public/samples/riya.jpg */
import { readFileSync } from "fs";
for (const l of readFileSync(".env.local", "utf8").split("\n")) { const i = l.indexOf("="); if (i > 0) process.env[l.slice(0, i)] ??= l.slice(i + 1); }
import { transcribe } from "../lib/pipeline";
(async () => {
  for (const f of process.argv.slice(2)) {
    const t = Date.now();
    const r = await transcribe({ mime: "image/jpeg", base64: readFileSync(f).toString("base64") });
    console.log(f, Date.now() - t, "ms via", r.llm.model, JSON.stringify(r.transcription));
  }
})().catch((e) => console.error("FAILED", e.message, JSON.stringify(e.attempts)));
