"use client";
import type { Lang, SolveResult, Transcription, TutorResult } from "./types";

/** Phone photos are 3-12 MB; shrink to ~1600px JPEG before upload (keeps us under serverless body limits). */
export async function downscale(file: File, max = 1600): Promise<string> {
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
    return c.toDataURL("image/jpeg", 0.85);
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
  transcribe: (image: string) => post<{ transcription: Transcription; llm: SolveResult["llm"] }>("/api/transcribe", { image }),
  solve: (t: Transcription, lang: Lang) => post<SolveResult>("/api/solve", { ...t, lang }),
  tutor: (t: Transcription, solved: SolveResult, lang: Lang) => post<TutorResult>("/api/tutor", { ...t, solved, lang }),
};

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
export function speak(text: string, onEnd?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) { onEnd?.(); return; }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\^2/g, " squared").replace(/\^/g, " to the power ").replace(/\*/g, " times "));
  const voices = window.speechSynthesis.getVoices();
  const v = voices.find((x) => x.lang === "en-IN") ?? voices.find((x) => x.lang.startsWith("hi")) ?? voices.find((x) => x.lang.startsWith("en"));
  if (v) u.voice = v;
  u.rate = 0.95;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
