import { speakToWav } from "@/lib/tts";
import { jsonError, rateLimited } from "@/lib/guard";

export const maxDuration = 60;

// Separate bucket from the text models: one clip per replay.
export async function POST(req: Request) {
  if (rateLimited(req, "voice", 30)) return jsonError("Too many voice requests, please wait a few minutes.", 429);
  const b = await req.json().catch(() => ({}));
  const text = String(b.text ?? "").trim().slice(0, 4000); // a whole lesson is one clip
  if (!text) return jsonError("Nothing to say.");
  try {
    const { wav, model } = await speakToWav(text, b.lang === "hinglish" ? "hinglish" : "en");
    return new Response(new Uint8Array(wav), { headers: { "content-type": "audio/wav", "x-voice-model": model, "cache-control": "no-store" } });
  } catch (e) {
    return jsonError((e as Error).message, 502);
  }
}
