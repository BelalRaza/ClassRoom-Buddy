"use client";
/**
 * "Video" without video generation: the verified solution steps are played on
 * a chalkboard one at a time, with the browser's own voice reading the reason
 * for each step. Free, instant, works in any language the model writes in,
 * and every step on screen has already passed the maths checker.
 */
import { useEffect, useRef, useState } from "react";
import MathLine from "./MathLine";
import { speak, stopSpeaking } from "@/lib/client";

export interface ReplayProps {
  question: string;
  wrongLine?: string;
  wrongNote?: string;
  steps: { math: string; why: string }[];
  answer: string;
  labels: { title: string; youWrote: string; answer: string };
}

export default function Replay({ question, wrongLine, wrongNote, steps, answer, labels }: ReplayProps) {
  const frames = [
    { kind: "q" as const, say: `${labels.title}. ${question}` },
    ...(wrongLine ? [{ kind: "wrong" as const, say: wrongNote ?? "" }] : []),
    ...steps.map((s, i) => ({ kind: "step" as const, i, say: s.why })),
    { kind: "ans" as const, say: `${labels.answer}: ${answer}` },
  ];
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!playing) return;
    const started = Date.now();
    // Each frame stays at least ~2.4s on screen, even if speech is unavailable and "ends" instantly.
    const advance = () => {
      timer.current = setTimeout(() => {
        setPos((p) => {
          if (p + 1 >= frames.length) { setPlaying(false); return p; }
          return p + 1;
        });
      }, Math.max(700, 2400 - (Date.now() - started)));
    };
    if (voice && frames[pos].say) speak(frames[pos].say, advance);
    else advance();
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, playing, voice]);

  useEffect(() => () => stopSpeaking(), []);

  const visibleSteps = frames.slice(0, pos + 1).filter((f) => f.kind === "step").length;
  const current = frames[pos];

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
      {current.kind === "ans" && <div className="board-answer">{answer}</div>}
      <div className="board-caption">{current.say}</div>
      <div className="board-controls">
        <button onClick={() => { if (playing) { setPlaying(false); stopSpeaking(); } else { if (pos >= frames.length - 1) setPos(0); setPlaying(true); } }}>
          {playing ? "⏸ Pause" : pos >= frames.length - 1 ? "↻ Replay" : "▶ Play"}
        </button>
        <button onClick={() => { stopSpeaking(); setPos((p) => Math.max(0, p - 1)); }} disabled={pos === 0}>◀</button>
        <button onClick={() => { stopSpeaking(); setPos((p) => Math.min(frames.length - 1, p + 1)); }} disabled={pos >= frames.length - 1}>▶</button>
        <button onClick={() => { setVoice((v) => !v); stopSpeaking(); }}>{voice ? "🔊 Voice on" : "🔇 Voice off"}</button>
        <span className="board-progress">{pos + 1}/{frames.length}</span>
      </div>
    </div>
  );
}
