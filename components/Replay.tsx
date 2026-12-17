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
  lesson: Lesson | null;
  lang: Lang;
  labels: { title: string; youWrote: string; answer: string; lessonLoading: string; voiceLoading: string; voiceDevice: string; slower: string; normal: string };
}

type Frame = { kind: "q" | "wrong" | "step" | "ans"; i?: number; say: string };

type FrameInput = Pick<ReplayProps, "question" | "wrongLine" | "wrongNote" | "steps" | "answer" | "lesson"> & { title: string; answerLabel: string };

/** Narration per frame: the lesson script when it has arrived, else the short notes we already have. */
export function buildFrames({ question, wrongLine, wrongNote, steps, answer, lesson, title, answerLabel }: FrameInput): Frame[] {
  return [
    { kind: "q", say: lesson?.intro || `${title}. ${question}` },
    ...(wrongLine ? [{ kind: "wrong" as const, say: lesson?.wrong || wrongNote || "" }] : []),
    ...steps.map((s, i) => ({ kind: "step" as const, i, say: lesson?.steps[i] || s.why })),
    { kind: "ans", say: lesson?.recap || `${answerLabel}: ${answer}` },
  ];
}

/** The whole narration as one text, so it is spoken as one clip (the page pre-fetches this exact string). */
export const narration = (frames: Frame[]) => frames.map((f) => f.say).filter(Boolean).join("\n\n");
const RATE = { normal: 0.9, slow: 0.78 }; // raw TTS runs at ~185 words/min; a classroom pace is ~150

export default function Replay({ question, wrongLine, wrongNote, steps, answer, lesson, lang, labels }: ReplayProps) {
  const frames = useMemo(
    () => buildFrames({ question, wrongLine, wrongNote, steps, answer, lesson, title: labels.title, answerLabel: labels.answer }),
    [lesson, question, wrongLine, wrongNote, steps, answer, labels.title, labels.answer],
  );

  // Where each frame starts, as a fraction of the whole narration (by word count).
  const starts = useMemo(() => {
    const w = frames.map((f) => Math.max(1, f.say.split(/\s+/).filter(Boolean).length));
    const total = w.reduce((a, b) => a + b, 0);
    let acc = 0;
    return w.map((n) => { const s = acc / total; acc += n; return s; });
  }, [frames]);
  const script = useMemo(() => narration(frames), [frames]);

  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(true);
  const [slow, setSlow] = useState(false);
  const [clip, setClip] = useState<{ url: string } | null | "loading" | "failed">(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch the narration as soon as the script exists; the student is usually still on the previous card.
  useEffect(() => {
    if (!lesson || !script) return;
    let live = true;
    setClip("loading");
    fetchVoice(script, lang).then((c) => { if (live) setClip(c ?? "failed"); });
    return () => { live = false; };
  }, [lesson, script, lang]);

  const useClip = voice && clip && typeof clip === "object";
  const deviceVoice = voice && clip === "failed";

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
    a.playbackRate = slow ? RATE.slow : RATE.normal;
    if (playing) a.play().catch(() => setClip("failed"));
    else a.pause();
  }, [playing, useClip, slow]);

  // Mode 2: device voice or no voice. Frames advance after speaking, or after reading time.
  useEffect(() => {
    if (!playing || useClip || (voice && clip === "loading")) return;
    let cancelled = false;
    const say = frames[pos].say;
    const next = () => {
      if (cancelled) return;
      timer.current = setTimeout(() => {
        setPos((p) => {
          if (p + 1 >= frames.length) { setPlaying(false); return p; }
          return p + 1;
        });
      }, deviceVoice ? 500 : Math.max(2500, say.split(/\s+/).length * 330));
    };
    if (deviceVoice && say) speak(say, next, slow ? 0.8 : 0.92);
    else next();
    return () => { cancelled = true; stopSpeaking(); if (timer.current) clearTimeout(timer.current); };
  }, [pos, playing, useClip, deviceVoice, voice, clip, slow, frames]);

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
  }

  const visibleSteps = frames.slice(0, pos + 1).filter((f) => f.kind === "step").length;
  const current = frames[pos];
  const status = !voice ? "" : clip === "loading" ? labels.voiceLoading : clip === "failed" ? labels.voiceDevice : "";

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
      {status && <div className="board-status">{clip === "loading" ? <span className="pulse">{status}</span> : status}</div>}
      <div className="board-controls">
        <button disabled={!lesson || (voice && clip === "loading")} onClick={togglePlay}>
          {playing ? "⏸ Pause" : pos >= frames.length - 1 && pos > 0 ? "↻ Replay" : "▶ Play"}
        </button>
        <button onClick={() => go(Math.max(0, pos - 1))} disabled={pos === 0}>◀</button>
        <button onClick={() => go(Math.min(frames.length - 1, pos + 1))} disabled={pos >= frames.length - 1}>▶</button>
        <button onClick={() => { stopAll(); setPlaying(false); setVoice((v) => !v); }}>{voice ? "🔊 Voice on" : "🔇 Voice off"}</button>
        <button onClick={() => setSlow((s) => !s)}>{slow ? labels.normal : labels.slower}</button>
        <span className="board-progress">{pos + 1}/{frames.length}</span>
      </div>
    </div>
  );
}
