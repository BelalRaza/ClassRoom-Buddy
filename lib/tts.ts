import { geminiKeys, keysFor, markLimited, markOk } from "./keys";
/**
 * Natural voice for the chalkboard replay via Gemini's text-to-speech models (free tier),
 * with its own fallback chain: TTS endpoints get overloaded (503) just like text models.
 * If every model fails, the browser falls back to the device's built-in voice.
 */
const DEFAULT_TTS = "gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts,gemini-2.5-pro-preview-tts";

/** Wrap raw 16-bit mono PCM in a WAV header so any browser can play it. */
function pcmToWav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const cache = new Map<string, { wav: Buffer; model: string }>();

export async function speakToWav(text: string, lang: "en" | "hinglish"): Promise<{ wav: Buffer; model: string }> {
  if (!geminiKeys().length) throw new Error("no GEMINI_API_KEY for voice");
  const cacheKey = `${lang}:${text}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  // Plain text only. Tested: these models read any "say it calmly:" style prefix out loud, and
  // reject a system instruction ("Developer instruction is not enabled"). Pace is set by the player.
  // Chosen by ear from side-by-side samples: Sulafat (warm) reading Devanagari for Hinglish, Kore for English.
  const voiceName = lang === "hinglish" ? process.env.TTS_VOICE_HINGLISH || "Sulafat" : process.env.TTS_VOICE || "Kore";
  const errors: string[] = [];
  for (const model of (process.env.TTS_MODELS || DEFAULT_TTS).split(",").map((m) => m.trim()).filter(Boolean)) {
    for (const { key, i } of keysFor(model)) try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        signal: AbortSignal.timeout(45000),
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ text }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
          },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 429) { markLimited(i, model, body); console.warn(`[keys] ${model}: key #${i + 1} hit its quota, moving to the next key`); }
      if (!res.ok) throw new Error(`${res.status}`);
      const part = body?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
      if (!part?.data) throw new Error("no audio");
      const raw = Buffer.from(part.data, "base64");
      const rate = Number(/rate=(\d+)/.exec(part.mimeType ?? "")?.[1] ?? 24000);
      const wav = raw.subarray(0, 4).toString() === "RIFF" ? raw : pcmToWav(raw, rate);
      markOk(i, model);
      const out = { wav, model };
      if (cache.size > 300) cache.clear();
      cache.set(cacheKey, out);
      return out;
    } catch (e) {
      errors.push(`${model}#${i}: ${(e as Error).message}`);
      // Only a used-up quota is specific to this key; overload or timeout affects the model for everyone.
      if (!(e as Error).message.startsWith("429")) break;
    }
  }
  throw new Error(`voice unavailable (${errors.join("; ")})`);
}
