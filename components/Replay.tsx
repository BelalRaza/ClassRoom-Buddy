"use client";
/**
 * The "video": the verified solution steps are drawn on a chalkboard one at a time while a
 * teacher's voice explains each one.
 *
 * - What is drawn comes from the solver and has passed the maths checker.
 * - What is said is a separate lesson script, written for listening (maths as words,
 *   2-3 sentences per step), so the narration never has to read symbols aloud.
 * - The voice is ONE Gemini text-to-speech clip for the whole lesson, fetched as soon as the
 *   script arrives. One clip, not one per frame: free-tier TTS quotas are a few dozen requests
 *   a day, and a single take has no gaps between frames. The board follows the audio: each
 *   frame's start is placed in proportion to its share of the words.
 * - If the natural voice is unavailable, the device voice reads frame by frame, sentence by sentence.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import MathLine from "./MathLine";
import { fetchVoice, speak, stopSpeaking } from "@/lib/client";
import type { Lang, Lesson } from "@/lib/types";

export interface ReplayProps {
  question: string;
  wrongLine?: string;
  wrongNote?: string;
  steps: { math: string; why: string }[];
  answer: string;
  /** Lesson scripts by language; a missing one is requested through requestLesson. */
  lessons: Partial<Record<Lang, Lesson>>;
  lang: Lang;
  requestLesson: (l: Lang) => void;
  labels: {
    title: string; youWrote: string; answer: string; lessonLoading: string; voiceLoading: string; voiceDevice: string;
    speed: string; voiceLang: string; voiceWait: (s: number) => string; noVoice: string;
  };
}

/** `say` is the caption on screen; `speak` is what the voice reads (Devanagari for Hinglish when available). */
type Frame = { kind: "q" | "wrong" | "step" | "ans"; i?: number; say: string; speak: string };

type FrameInput = Pick<ReplayProps, "question" | "wrongLine" | "wrongNote" | "steps" | "answer"> & { lesson: Lesson | null; title: string; answerLabel: string };

/** Narration per frame: the lesson script when it has arrived, else the short notes we already have. */
export function buildFrames({ question, wrongLine, wrongNote, steps, answer, lesson, title, answerLabel }: FrameInput): Frame[] {
  const sp = lesson?.speech;
  const f = (kind: Frame["kind"], say: string, speak: string | undefined, i?: number): Frame => ({ kind, i, say, speak: speak || say });
  return [
    f("q", lesson?.intro || `${title}. ${question}`, sp?.intro),
    ...(wrongLine ? [f("wrong", lesson?.wrong || wrongNote || "", sp?.wrong)] : []),
    ...steps.map((s, i) => f("step", lesson?.steps[i] || s.why, sp?.steps[i], i)),
    f("ans", lesson?.recap || `${answerLabel}: ${answer}`, sp?.recap),
  ];
}

/** The whole narration as one text, so it is spoken as one clip (the page pre-fetches this exact string). */
export const narration = (frames: Frame[]) => frames.map((f) => f.speak).filter(Boolean).join("\n\n");
// Raw TTS runs at ~185 words/min; "1×" is a classroom pace (~150), and the other speeds are relative to it.
const BASE_RATE = 0.9;
const SPEEDS = [0.75, 1, 1.25, 1.5];

export default function Replay({ question, wrongLine, wrongNote, steps, answer, lessons, lang: uiLang, requestLesson, labels }: ReplayProps) {
  // The voice language follows the page language until the student picks one here.
  const [lang, setLang] = useState<Lang>(uiLang);
  useEffect(() => setLang(uiLang), [uiLang]);
  const lesson = lessons[lang] ?? null;
  // Never sit on "writing the lesson" forever: ask for this language's script whenever it's missing.
  useEffect(() => { if (!lesson) requestLesson(lang); });

  const frames = useMemo(
    () => buildFrames({ question, wrongLine, wrongNote, steps, answer, lesson, title: labels.title, answerLabel: labels.answer }),
    [lesson, question, wrongLine, wrongNote, steps, answer, labels.title, labels.answer],
  );

  // Where each frame starts, as a fraction of the whole narration (by word count).
  const starts = useMemo(() => {
    // The audio follows the spoken text, so time the board by its words.
    const w = frames.map((f) => Math.max(1, f.speak.split(/\s+/).filter(Boolean).length));
    const total = w.reduce((a, b) => a + b, 0);
    let acc = 0;
    return w.map((n) => { const s = acc / total; acc += n; return s; });
  }, [frames]);
  const script = useMemo(() => narration(frames), [frames]);

  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [clip, setClip] = useState<{ url: string } | null | "loading" | "failed">(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [waitFrom, setWaitFrom] = useState(0);
  const [mute, setMute] = useState(false); // the device voice turned out not to work
  const [, tick] = useState(0);

  // Fetch the narration as soon as the script exists; the student is usually still on the previous card.
  useEffect(() => {
    if (!lesson || !script) return;
    let live = true;
    setClip("loading");
    fetchVoice(script, lang).then((c) => { if (live) setClip(c ?? "failed"); });
    return () => { live = false; };
  }, [lesson, script, lang]);

  const useClip = voice && clip && typeof clip === "object";
  const deviceVoice = voice && clip === "failed" && !mute;
  // Play was pressed but the script or voice isn't ready: show a counter, start by itself when ready.
  const waiting = playing && (!lesson || (voice && (clip === "loading" || clip === null)));
  useEffect(() => {
    if (!waiting) return;
    setWaitFrom(Date.now());
    const iv = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, [waiting]);

  function stopAll() {
    stopSpeaking();
    audio.current?.pause();
    if (timer.current) clearTimeout(timer.current);
  }

  // Mode 1: natural voice. The audio drives the board.
  useEffect(() => {
    if (!useClip) return;
    const a = audio.current ?? (audio.current = new Audio());
    if (a.src !== clip.url) a.src = clip.url;
    const onTime = () => {
      if (!a.duration || !isFinite(a.duration)) return;
      const f = a.currentTime / a.duration;
      let p = 0;
      for (let i = 0; i < starts.length; i++) if (f >= starts[i]) p = i;
      setPos(p);
    };
    const onEnd = () => { setPos(frames.length - 1); setPlaying(false); };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("ended", onEnd);
    return () => { a.removeEventListener("timeupdate", onTime); a.removeEventListener("ended", onEnd); };
  }, [useClip, clip, starts, frames.length]);

  useEffect(() => {
    if (!useClip || !audio.current) return;
    const a = audio.current;
    a.playbackRate = BASE_RATE * speed;
    if (playing) a.play().catch(() => setClip("failed"));
    else a.pause();
  }, [playing, useClip, speed]);

  // Mode 2: device voice or no voice. Frames advance after speaking, or after reading time.
  useEffect(() => {
    if (!playing || useClip || waiting) return;
    let cancelled = false;
    const say = frames[pos].speak;
    const started = Date.now();
    const readTime = Math.max(2500, (say.split(/\s+/).length * 330) / speed); // ~180 words/min reading pace
    const next = (spoken: boolean) => {
      if (cancelled) return;
      timer.current = setTimeout(() => {
        setPos((p) => {
          if (p + 1 >= frames.length) { setPlaying(false); return p; }
          return p + 1;
        });
      }, spoken ? 500 : Math.max(0, readTime - (Date.now() - started)));
    };
    if (deviceVoice && say) speak(say, () => next(true), 0.92 * speed, () => { setMute(true); next(false); });
    else next(false);
    return () => { cancelled = true; stopSpeaking(); if (timer.current) clearTimeout(timer.current); };
  }, [pos, playing, useClip, deviceVoice, voice, clip, speed, frames]);

  useEffect(() => () => stopAll(), []);

  function go(p: number) {
    if (useClip && audio.current?.duration) {
      audio.current.currentTime = starts[p] * audio.current.duration + 0.05;
      setPos(p);
      return;
    }
    stopAll();
    setPos(p);
  }
  function togglePlay() {
    if (playing) { setPlaying(false); stopAll(); return; }
    if (pos >= frames.length - 1) go(0);
    setPlaying(true);
    // Start the sound inside the click itself: browsers may block audio started later by code.
    if (useClip) {
      const a = audio.current ?? (audio.current = new Audio());
      if (a.src !== clip.url) a.src = clip.url;
      a.playbackRate = BASE_RATE * speed;
      a.play().catch(() => setClip("failed"));
    }
  }
  function pickLang(l: Lang) {
    if (l === lang) return;
    stopAll();
    if (audio.current) { audio.current.removeAttribute("src"); audio.current.load(); }
    setPlaying(false);
    setPos(0);
    setClip(null);
    setLang(l);
  }

  const visibleSteps = frames.slice(0, pos + 1).filter((f) => f.kind === "step").length;
  const current = frames[pos];
  const status = waiting
    ? labels.voiceWait(Math.max(0, Math.round((Date.now() - waitFrom) / 1000)))
    : !voice ? "" : clip === "loading" ? labels.voiceLoading : clip === "failed" ? (mute ? labels.noVoice : labels.voiceDevice) : "";

  return (
    <div className="board">
      <div className="board-q">{question}</div>
      {wrongLine && pos >= 1 && (
        <div className={`board-wrong ${current.kind === "wrong" ? "active" : ""}`}>
          <span className="board-label">{labels.youWrote}</span>
          <s><MathLine raw={wrongLine} /></s>
        </div>
      )}
      <ol className="board-steps">
        {steps.slice(0, visibleSteps).map((s, i) => (
          <li key={i} className={current.kind === "step" && current.i === i ? "active" : ""}>
            <MathLine raw={s.math} />
          </li>
        ))}
      </ol>
      {current.kind === "ans" && <div className="board-answer"><MathLine raw={answer} /></div>}
      <div className="board-caption">{!lesson ? <span className="pulse">{labels.lessonLoading}</span> : current.say}</div>
      {status && <div className="board-status">{clip === "loading" || waiting ? <span className="pulse">{status}</span> : status}</div>}
      <div className="board-controls">
        <span className="board-lang">
          {labels.voiceLang}
          <button className={lang === "en" ? "on" : ""} onClick={() => pickLang("en")}>English</button>
          <button className={lang === "hinglish" ? "on" : ""} onClick={() => pickLang("hinglish")}>Hinglish</button>
        </span>
      </div>
      <div className="board-controls">
        <button onClick={togglePlay}>
          {playing ? "⏸ Pause" : pos >= frames.length - 1 && pos > 0 ? "↻ Replay" : "▶ Play"}
        </button>
        <button onClick={() => go(Math.max(0, pos - 1))} disabled={pos === 0}>◀</button>
        <button onClick={() => go(Math.min(frames.length - 1, pos + 1))} disabled={pos >= frames.length - 1}>▶</button>
        <button onClick={() => { stopAll(); setPlaying(false); setVoice((v) => !v); }}>{voice ? "🔊 Voice on" : "🔇 Voice off"}</button>
        <span className="board-speed" role="group" aria-label={labels.speed}>
          {labels.speed}
          {SPEEDS.map((x) => (
            <button key={x} className={speed === x ? "on" : ""} aria-pressed={speed === x} onClick={() => setSpeed(x)}>{x}×</button>
          ))}
        </span>
        <span className="board-progress">{pos + 1}/{frames.length}</span>
      </div>
    </div>
  );
}
