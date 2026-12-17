"use client";
import type { Lang, Lesson, SolveResult, Transcription, TutorResult } from "./types";

/** Phone photos are 3-12 MB; shrink to ~1600px JPEG before upload (keeps us under serverless body limits). */
/**
 * Shrink several pages so the whole request stays under the host's body limit (~4.5 MB on Vercel).
 * Steps quality and size down until they fit; handwriting stays readable at 1200 px.
 */
export async function downscaleAll(files: File[], budget = 3_800_000): Promise<string[]> {
  for (const [max, q] of [[1600, 0.85], [1400, 0.75], [1200, 0.65]] as const) {
    const out = await Promise.all(files.map((f) => downscale(f, max, q)));
    if (out.reduce((n, s) => n + s.length, 0) <= budget) return out;
  }
  throw new Error("These photos are too large together. Try fewer pages at once, then add the rest.");
}

export async function downscale(file: File, max = 1600, quality = 0.85): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  // The server gives up after ~50 s; never let a student wait longer than this.
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(65000) });
  } catch (e) {
    throw new Error((e as Error).name === "TimeoutError" ? "This is taking too long: the free AI models are busy. Please try again." : "Network problem. Check your connection and try again.");
  }
  const json = await res.json().catch(() => ({ error: "Server returned an invalid response." }));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

export const api = {
  transcribe: (images: string[], continuation = false) =>
    post<{ transcription: Transcription; llm: SolveResult["llm"] }>("/api/transcribe", { images, continuation }),
  solve: (t: Transcription, lang: Lang) => post<SolveResult>("/api/solve", { ...t, lang }),
  tutor: (t: Transcription, solved: SolveResult, lang: Lang) => post<TutorResult>("/api/tutor", { ...t, solved, lang }),
  doubt: (t: Transcription, solved: SolveResult, ctx: { diagnosis: string; title: string; hints: string[]; unlocked: boolean }, history: { q: string; a: string }[], question: string, lang: Lang) =>
    post<{ reply: string; check: { question: string; answer: number } | null; on_topic: boolean; checkedClaims: number }>("/api/doubt", { ...t, solved, ...ctx, history, question, lang }),
  lesson: (t: Transcription, solved: SolveResult, wrongLine: number | null, diagnosis: string, lang: Lang) =>
    post<Lesson>("/api/lesson", { ...t, solved, wrongLine, diagnosis, lang }),
};

// ---------------------------------------------------------------- natural voice (Gemini TTS via our server)
const voiceCache = new Map<string, Promise<{ url: string; model: string } | null>>();

/** Fetch a spoken clip once; repeated calls share the same promise. Resolves null if no voice is available. */
export function fetchVoice(text: string, lang: Lang): Promise<{ url: string; model: string } | null> {
  const key = `${lang}:${text}`;
  let p = voiceCache.get(key);
  if (!p) {
    p = fetch("/api/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, lang }), signal: AbortSignal.timeout(60000) })
      .then(async (r) => (r.ok ? { url: URL.createObjectURL(await r.blob()), model: r.headers.get("x-voice-model") ?? "gemini-tts" } : null))
      .catch(() => null);
    voiceCache.set(key, p);
    p.then((v) => { if (!v) voiceCache.delete(key); }); // allow a retry later
  }
  return p;
}

// ---------------------------------------------------------------- learner memory (this device only)
export interface Profile {
  sessions: number;
  misconceptions: Record<string, { title: string; count: number; last: string }>;
}
const KEY = "buddy-profile-v1";

export function loadProfile(): Profile {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "") as Profile;
  } catch {
    return { sessions: 0, misconceptions: {} };
  }
}

/** Records the mistake and returns how many times it has now been seen. */
export function rememberMistake(id: string, title: string): number {
  const p = loadProfile();
  p.sessions += 1;
  if (id && id !== "other") {
    const m = p.misconceptions[id] ?? { title, count: 0, last: "" };
    m.count += 1;
    m.title = title;
    m.last = new Date().toISOString();
    p.misconceptions[id] = m;
  }
  localStorage.setItem(KEY, JSON.stringify(p));
  return id && id !== "other" ? p.misconceptions[id].count : 0;
}

export function forgetProfile() {
  localStorage.removeItem(KEY);
}

// ---------------------------------------------------------------- voice
/**
 * Device voice, used only when the natural voice is unavailable. Spoken one sentence at a time:
 * Chrome silently drops words or stops on long utterances.
 */
export function speak(text: string, onEnd?: () => void, rate = 0.9, onFail?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) { (onFail ?? onEnd)?.(); return; }
  // Some devices (and browsers without voices) "finish" an utterance instantly without ever
  // starting it. Treat that as no voice, so the caller can slow down instead of racing ahead.
  let started = false;
  const done = () => (started || !onFail ? onEnd?.() : onFail());
  window.speechSynthesis.cancel();
  const clean = text.replace(/\^2/g, " squared").replace(/\^/g, " to the power ").replace(/\*/g, " times ");
  const sentences = clean.match(/[^.!?]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [clean];
  const voices = window.speechSynthesis.getVoices();
  // Devanagari text needs a Hindi voice; anything else an Indian-English one if the device has it.
  const hindi = /[\u0900-\u097F]/.test(clean);
  const v = hindi
    ? voices.find((x) => x.lang === "hi-IN") ?? voices.find((x) => x.lang.startsWith("hi")) ?? voices.find((x) => x.lang === "en-IN")
    : voices.find((x) => x.lang === "en-IN") ?? voices.find((x) => x.lang.startsWith("en"));
  let i = 0;
  const next = () => {
    if (i >= sentences.length) { done(); return; }
    const u = new SpeechSynthesisUtterance(sentences[i++]);
    if (v) u.voice = v;
    u.rate = rate;
    u.onstart = () => { started = true; };
    u.onend = next;
    u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") done(); };
    window.speechSynthesis.speak(u);
  };
  next();
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
