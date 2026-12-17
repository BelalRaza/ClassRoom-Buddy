"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import MathLine from "@/components/MathLine";
import Replay, { buildFrames, narration } from "@/components/Replay";
import { api, downscaleAll, rememberMistake, loadProfile, forgetProfile, fetchVoice } from "@/lib/client";
import { checkFixedLine, trace, parseAnswer, sameSolutions, sameExpression, evalExpr, type Task } from "@/lib/mathcheck";
import { SAMPLES } from "@/lib/samples";
import { uiText } from "@/lib/ui-text";
import type { Lang, Lesson, SolveResult, Transcription, TutorResult } from "@/lib/types";

type Phase = "start" | "reading" | "confirm" | "locate" | "tutor";
type Rung = "hint_where" | "hint_what" | "contradiction" | "example" | "replay" | "prereq" | "teacher";
type Card =
  | { k: "found" }
  | { k: "line-fine"; line: number }
  | { k: "rung"; rung: Rung }
  | { k: "fix-wrong"; partial: boolean }
  | { k: "fixed" }
  | { k: "solution" }
  | { k: "twin" }
  | { k: "twin-result"; ok: boolean }
  | { k: "all-correct" }
  | { k: "wrap" };

const RUNG_INDEX: Record<Rung, number> = { hint_where: 0, hint_what: 1, contradiction: 2, example: 3, replay: 4, prereq: 5, teacher: 6 };
/**
 * No question visible (rough work, or the question was on another page)? Use the first line of
 * working as the starting point, so every later line is checked against it.
 */
function withStartingPoint(t: Transcription, note: string): Transcription {
  if (t.question_text.trim() || t.question_math.some((q) => q.trim()) || !t.lines[0]?.trim()) {
    return { ...t, question_math: t.question_math.length ? t.question_math : [""] };
  }
  const first = t.lines[0].replace(/^\s*=\s*/, "");
  return {
    ...t,
    question_math: [first],
    task: first.includes("=") ? "solve_equation" : t.task === "prove_identity" ? "prove_identity" : "simplify",
    unclear: note ? [...t.unclear, note] : t.unclear,
  };
}

const EMPTY: Transcription = { question_text: "", question_math: [""], task: "solve_equation", variables: ["x"], lines: [""], legibility: "good", unclear: [] };

export default function Home() {
  const [lang, setLang] = useState<Lang>("en");
  const T = uiText(lang);
  const [phase, setPhase] = useState<Phase>("start");
  const [images, setImages] = useState<string[]>([]); // pages, in order
  const [addingPage, setAddingPage] = useState(false);
  const [t, setT] = useState<Transcription>(EMPTY);
  const [solved, setSolved] = useState<SolveResult | null>(null);
  const [tut, setTut] = useState<TutorResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [rungPos, setRungPos] = useState(0);
  // Narration script for the chalkboard replay; fetched one rung early so it's ready on arrival.
  // One script per language, fetched on demand (the replay has its own English/Hinglish switch).
  const [lessons, setLessons] = useState<Partial<Record<Lang, Lesson>>>({});
  const lessonAsked = useRef(new Set<string>());
  const lessonsRef = useRef(lessons);
  lessonsRef.current = lessons;
  /** Runs (per language) where the student has shown they're struggling, so the voice is worth making. */
  const voiceWanted = useRef(new Set<string>());
  const [pendingTap, setPendingTap] = useState<number | "none" | null>(null);
  const [fixOpen, setFixOpen] = useState(false);
  const [fixText, setFixText] = useState("");
  const [twinInput, setTwinInput] = useState("");
  const [twinTries, setTwinTries] = useState(0);
  const [hints, setHints] = useState(0);
  const [seenCount, setSeenCount] = useState(0);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [showChecks, setShowChecks] = useState(false);
  const [hasHistory, setHasHistory] = useState(false);
  const [stage, setStage] = useState<"solving" | "hints" | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [, setTick] = useState(0);
  const waiters = useRef<(() => void)[]>([]);
  const feedEnd = useRef<HTMLDivElement>(null);
  const runId = useRef(0);

  const ready = !!(solved && tut);
  // The tap can be judged as soon as the CODE has found the broken line (~2 s). Hints arrive a few
  // seconds later. Only when the code couldn't check do we need the AI's opinion first.
  const canJudge = !!solved && (solved.trace.mode === "other"
    ? !!tut
    : solved.trace.breakIndex !== null || solved.trace.breakKind === "none" || !!tut);
  // Where did it break? The code checker wins when it can check. For "other" questions it only
  // audits arithmetic, so a method error the AI spotted EARLIER takes priority (root cause first).
  const codeBreak = solved?.trace.breakIndex ?? null;
  const aiBreak = tut?.ai_break_line ?? null;
  const breakLine = !solved ? null
    : solved.trace.mode === "other" && aiBreak !== null && (codeBreak === null || aiBreak < codeBreak) ? aiBreak
    : codeBreak ?? aiBreak;
  const verifiedBreak = breakLine !== null && breakLine === codeBreak;
  const allCorrect = solved?.trace.breakKind === "none" || (solved?.trace.breakKind === "unknown" && tut?.error_type === "none");

  const ladder: Rung[] = useMemo(() => {
    if (!tut) return ["hint_where", "hint_what"]; // always the first two rungs; content fills in when ready
    return (["hint_where", "hint_what", tut.counterexample ? "contradiction" : null, tut.worked_example.steps.length ? "example" : null, "replay", tut.prerequisite ? "prereq" : null, "teacher"] as (Rung | null)[]).filter(Boolean) as Rung[];
  }, [tut]);

  // localStorage only exists in the browser, so read it after hydration.
  useEffect(() => { setHasHistory(Object.keys(loadProfile().misconceptions).length > 0); }, [phase]);
  useEffect(() => { feedEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [cards, fixOpen]);

  // ---------------------------------------------------------------- analysis
  async function analyse(tr: Transcription, l: Lang) {
    const id = ++runId.current;
    setError(null);
    setStage("solving");
    setStartedAt(Date.now());
    try {
      const s = await api.solve(tr, l);
      if (id !== runId.current) return;
      setSolved(s);
      setStage("hints");
      const tu = await api.tutor(tr, s, l);
      if (id !== runId.current) return;
      setTut(tu);
      setStage(null);
    } catch (e) {
      if (id !== runId.current) return;
      // Never leave the student staring at a spinner: drop anything waiting on this run.
      setError((e as Error).message);
      setStage(null);
      setPendingTap(null);
      waiters.current = [];
    }
  }

  /** Back to the confirm screen with the same transcription, e.g. after an error. */
  function editWork() {
    runId.current++;
    setSolved(null); setTut(null); setError(null); setStage(null); setCards([]); setRungPos(0); setLessons({});
    setPendingTap(null); setFixOpen(false); setHighlight(null); setHints(0);
    waiters.current = [];
    setPhase("confirm");
  }

  function reset() {
    runId.current++;
    setPhase("start"); setImages([]); setT(EMPTY); setSolved(null); setTut(null); setError(null); setLessons({});
    setCards([]); setRungPos(0); setPendingTap(null); setFixOpen(false); setFixText(""); setTwinInput("");
    setTwinTries(0); setHints(0); setHighlight(null); setSeenCount(0); setStage(null);
    waiters.current = [];
  }

  // Re-render once a second while waiting, so the elapsed-time message stays honest.
  useEffect(() => {
    if (!stage) return;
    const iv = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, [stage]);

  async function onFiles(list: FileList | null) {
    const files = [...(list ?? [])];
    if (!files.length) return;
    reset();
    if (files.length > 4) { setError(T.tooMany); return; }
    setPhase("reading");
    try {
      const imgs = await downscaleAll(files);
      setImages(imgs);
      const r = await api.transcribe(imgs);
      setT(withStartingPoint({ ...r.transcription, lines: r.transcription.lines.length ? r.transcription.lines : [""] }, T.noQuestion));
      setPhase("confirm");
    } catch (e) {
      setError((e as Error).message);
      setPhase("start");
    }
  }

  /** Another page, read on its own and appended, so corrections already made on this screen are kept. */
  async function addPage(list: FileList | null) {
    const files = [...(list ?? [])];
    if (!files.length) return;
    if (images.length + files.length > 6) { setError(T.tooMany); return; }
    setAddingPage(true);
    setError(null);
    try {
      const imgs = await downscaleAll(files);
      const r = await api.transcribe(imgs, true);
      const n = r.transcription;
      setImages((cur) => [...cur, ...imgs]);
      setT((cur) => ({
        ...cur,
        question_text: cur.question_text || n.question_text,
        question_math: cur.question_math.some((q) => q.trim()) ? cur.question_math : n.question_math,
        lines: [...cur.lines.filter((l) => l.trim()), ...n.lines],
        unclear: [...cur.unclear, ...n.unclear],
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAddingPage(false);
    }
  }

  function confirm() {
    const lines = t.lines.filter((l) => l.trim());
    if (!lines.length) { setError(T.emptyWork); return; }
    const clean = withStartingPoint({ ...t, lines, question_math: t.question_math.filter((l) => l.trim()) }, "");
    setError(null);
    setT(clean);
    setPhase("locate");
    analyse(clean, lang); // runs while the student is thinking about where they went wrong
  }

  function changeLang(l: Lang) {
    setLang(l);
    if (phase === "locate" || phase === "tutor") {
      setTut(null);
      setLessons({});
      analyse(t, l); // re-fetch explanations in the new language; cards re-render from fresh text
    }
  }

  // ---------------------------------------------------------------- student actions
  const push = (...c: Card[]) => setCards((cs) => [...cs, ...c]);

  /** Ask for the lesson script in `l` once per run. Safe to call repeatedly (the replay calls it too). */
  function ensureLesson(l: Lang = lang) {
    const key = `${runId.current}:${l}`;
    if (!solved || !tut || lessonAsked.current.has(key)) return;
    lessonAsked.current.add(key);
    const id = runId.current;
    const fallback: Lesson = { intro: "", wrong: "", steps: [], recap: "", llm: { provider: "none", model: "", attempts: [] } };
    api.lesson(t, solved, breakLine, tut.diagnosis, l)
      .then((ls) => {
        if (id !== runId.current) return;
        setLessons((m) => ({ ...m, [l]: ls }));
        if (voiceWanted.current.has(key)) voiceFor(ls, l);
      })
      .catch(() => { if (id === runId.current) setLessons((m) => ({ ...m, [l]: fallback })); }); // replay still works with the short notes
  }

  /** Start making the replay's voice. Same string the player builds, so the player reuses this request. */
  function voiceFor(ls: Lesson, l: Lang) {
    if (!solved || !tut) return;
    fetchVoice(narration(buildFrames({
      question: t.question_text || t.question_math.join(", "),
      wrongLine: breakLine !== null ? t.lines[breakLine] : undefined,
      wrongNote: tut.diagnosis, steps: solved.steps, answer: solved.final_answer, lesson: ls,
      title: T.replayTitle, answerLabel: T.answer,
    })), l);
  }

  /**
   * First sign of struggle (a wrong tap, "No idea", "Still confused"): start the voice now, a minute
   * or more before the replay is reached. Not earlier: the daily voice quota is small, and a student
   * who spots and fixes the mistake straight away never opens the replay.
   */
  function warmVoice(l: Lang = lang) {
    const key = `${runId.current}:${l}`;
    if (voiceWanted.current.has(key)) return;
    voiceWanted.current.add(key);
    const ls = lessonsRef.current[l];
    if (ls) voiceFor(ls, l);
    else ensureLesson(l); // the voice starts when the script arrives
  }

  // The script depends only on the maths (question, broken line, diagnosis), never on the student's
  // clicks, so it is written as soon as the diagnosis is in. Text models are cheap; this costs nothing visible.
  useEffect(() => {
    if (solved && tut && !allCorrect) ensureLesson(lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solved, tut]);

  function nextRung() {
    const r = ladder[Math.min(rungPos, ladder.length - 1)];
    if (!r) return;
    warmVoice();
    setRungPos((p) => p + 1);
    setHints((h) => h + 1);
    if (r === "hint_where" || r === "hint_what") setHighlight(breakLine);
    if (r === "teacher") { setFixOpen(false); setSeenCount(rememberMistake(tut!.misconception_id, tut!.title)); push({ k: "rung", rung: r }, { k: "solution" }); return; }
    push({ k: "rung", rung: r });
  }

  function judgeTap(tap: number | "none") {
    setPhase("tutor");
    if (allCorrect) { push({ k: "all-correct" }, { k: "twin" }); return; }
    if (tap !== "none" && tap === breakLine) { push({ k: "found" }); setFixOpen(true); setHighlight(breakLine); return; }
    if (tap !== "none") push({ k: "line-fine", line: tap });
    nextRung();
  }

  useEffect(() => {
    if (pendingTap !== null && canJudge) { judgeTap(pendingTap); setPendingTap(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTap, canJudge]);

  function tap(i: number | "none") {
    if (phase !== "locate") return;
    if (canJudge) judgeTap(i); else setPendingTap(i);
  }

  function skipToSolution() {
    setPhase("tutor");
    const go = () => push({ k: "solution" }, { k: "twin" });
    if (solved) go(); else waitThen(go); // the solution only needs the verified steps
  }
  function waitThen(fn: () => void) { waiters.current.push(fn); }
  useEffect(() => { if (solved) { waiters.current.forEach((f) => f()); waiters.current = []; } }, [solved]);

  function submitFix() {
    if (!solved || breakLine === null) return;
    if (!verifiedBreak) {
      // Can't verify a rewrite of this kind of line: let the student compare with the correct solution.
      setFixOpen(false);
      push({ k: "solution" }, { k: "twin" });
      return;
    }
    const input = { task: solved.task, question: t.question_math, solutions: solved.solutions, lines: t.lines };
    const ok = verifiedBreak ? checkFixedLine(input, breakLine, fixText) : false;
    // "x = 2, x = -3": one answer survives, one doesn't. Worth saying so specifically.
    const lines = [...t.lines.slice(0, breakLine), fixText];
    const partial = !ok && verifiedBreak && trace({ ...input, lines }).verdicts[breakLine]?.status === "lost";
    if (ok) {
      setFixOpen(false);
      setHighlight(null);
      push({ k: "fixed" }, { k: "twin" });
    } else {
      push({ k: "fix-wrong", partial });
      nextRung();
    }
  }

  function checkTwin() {
    const tw = tut?.twin;
    if (!tw) return;
    let ok = false;
    if (tw.answer) {
      const a = parseAnswer(twinInput, tw.variables);
      ok = !!a && sameSolutions(a, tw.answer);
    } else if (tw.task === "simplify" || tw.task === "prove_identity") {
      ok = !!tw.question_math[0] && sameExpression(twinInput, tw.question_math[0]) && twinInput.replace(/\s/g, "") !== tw.question_math[0].replace(/\s/g, "");
    }
    setTwinTries((n) => n + 1);
    if (ok) {
      setSeenCount(rememberMistake(allCorrect ? "" : tut!.misconception_id, tut!.title));
      push({ k: "twin-result", ok: true }, { k: "wrap" });
    } else {
      push({ k: "twin-result", ok: false });
      // Second miss after seeing the solution → stop looping and hand over honestly.
      if (twinTries >= 1 || rungPos >= ladder.length) { setRungPos(ladder.length - 1); setSeenCount(rememberMistake(tut!.misconception_id, tut!.title)); push({ k: "rung", rung: "teacher" }); }
    }
  }

  // ---------------------------------------------------------------- render helpers
  const finishedTwin = cards.some((c) => c.k === "twin-result" && c.ok) || cards.some((c) => c.k === "rung" && c.rung === "teacher");
  const twinShown = cards.some((c) => c.k === "twin");
  const showLadderActions = phase === "tutor" && canJudge && !allCorrect && !twinShown && !finishedTwin;

  const preparing = (i: number) => <div className="card neutral pulse" key={i}>{T.preparing}</div>;

  function renderCard(c: Card, i: number) {
    if (!solved) return null;
    // Cards that only need the code's verdict render at once; AI-written ones show "preparing" until ready.
    if (!tut && (c.k === "twin" || c.k === "twin-result" || c.k === "wrap")) return preparing(i);
    switch (c.k) {
      case "found":
        return <div className="card good" key={i}><b>🎯 {tut?.praise_found || T.foundGeneric}</b></div>;
      case "line-fine":
        return <div className="card neutral" key={i}>{T.lineFine(c.line + 1)}</div>;
      case "fix-wrong":
        return <div className="card warn" key={i}>{c.partial ? T.fixPartial : T.fixWrong}</div>;
      case "fixed":
        return (
          <div className="card good" key={i}>
            <b>{T.fixed}</b>
            {tut && <p className="diag"><b>{tut.title}.</b> {tut.diagnosis}</p>}
          </div>
        );
      case "all-correct":
        return <div className="card good" key={i}><b>{T.allCorrect}</b>{tut && <p>{tut.all_correct_message}</p>}</div>;
      case "rung":
        return renderRung(c.rung, i);
      case "solution":
        return (
          <div className="card" key={i}>
            <div className="card-tag">{T.solutionTitle}</div>
            {breakLine !== null && !allCorrect && (
              <div className="compare">
                <div><span className="pill bad">{T.youWrote}</span> <s><MathLine raw={t.lines[breakLine]} /></s></div>
                {tut && <p className="diag"><b>{tut.title}.</b> {tut.diagnosis}</p>}
              </div>
            )}
            <ol className="steps">
              {solved.steps.map((s, j) => (
                <li key={j}><MathLine raw={s.math} /><span className="why">{s.why}</span></li>
              ))}
            </ol>
            <div className="final">{T.answer}: <b>{solved.final_answer}</b></div>
          </div>
        );
      case "twin":
        if (!tut?.twin) return null;
        return (
          <div className="card twin" key={i}>
            <div className="card-tag">{T.twinTitle}</div>
            <p className="twin-q">{tut.twin.question_text}</p>
            {!finishedTwin && !tut.twin.answer && tut.twin.task !== "simplify" && tut.twin.task !== "prove_identity" ? (
              <SelfCheck answer={tut.twin.answer_display} T={T} onResult={(ok) => {
                setSeenCount(rememberMistake(allCorrect ? "" : tut!.misconception_id, tut!.title));
                push({ k: "twin-result", ok }, ...(ok ? [{ k: "wrap" } as Card] : []));
              }} />
            ) : !finishedTwin && (
              <div className="row">
                <input value={twinInput} onChange={(e) => setTwinInput(e.target.value)} placeholder={tut?.twin && tut.twin.task !== "solve_equation" ? T.twinPlaceholderExpr : tut?.twin && tut.twin.variables.length > 1 ? T.twinPlaceholder.replace("x = 2", "x = 1, y = 2") : T.twinPlaceholder} onKeyDown={(e) => e.key === "Enter" && checkTwin()} />
                <button className="primary" onClick={checkTwin} disabled={!twinInput.trim()}>{T.check}</button>
              </div>
            )}
            {twinInput && <div className="preview"><MathLine raw={twinInput} /></div>}
          </div>
        );
      case "twin-result":
        return c.ok
          ? <div className="card good" key={i}><b>{T.twinRight}</b></div>
          : (
            <div className="card warn" key={i}>
              {T.twinWrong}
              {tut?.twin?.answer_display && twinTries >= 2 && <p>{T.answer}: <b>{tut.twin.answer_display}</b></p>}
              {!cards.some((x) => x.k === "rung" && x.rung === "replay") && <button onClick={() => push({ k: "rung", rung: "replay" })}>🎬 {T.rung[4]}</button>}
            </div>
          );
      case "wrap": {
        const n = seenCount;
        return (
          <div className="card wrap" key={i}>
            <div className="card-tag">{T.wrapTitle}</div>
            <p>{T.hintsUsed(hints)}</p>
            {n > 1 && <p className="memory">🧠 {T.seenBefore(n, tut!.title)}</p>}
            {tut!.common_mistakes.length > 0 && (<><p>{T.watchOut}</p><ul>{tut!.common_mistakes.map((m, j) => <li key={j}>{m}</li>)}</ul></>)}
            <button className="primary" onClick={reset}>{T.another}</button>
          </div>
        );
      }
    }
  }

  function renderRung(r: Rung, i: number) {
    if (!solved) return null;
    if (!tut) return preparing(i);
    const tag = T.rung[RUNG_INDEX[r]];
    switch (r) {
      case "hint_where":
        return <div className="card hint" key={i}><div className="card-tag">💡 {tag}</div>{tut.hint_where}</div>;
      case "hint_what":
        return <div className="card hint" key={i}><div className="card-tag">💡 {tag}</div>{tut.hint_what}</div>;
      case "contradiction": {
        const c = tut.counterexample!;
        const intro = /\d/.test(tut.contradiction_intro) ? "" : tut.contradiction_intro;
        return (
          <div className="card hint" key={i}>
            <div className="card-tag">🧪 {tag}</div>
            {intro && <p>{intro}</p>}
            <p>{T.testRule}: <MathLine raw={`${c.lhs} = ${c.rhs}`} /></p>
            <p>{T.try} {Object.entries(c.scope).map(([k, v]) => `${k} = ${Math.round(v * 1000) / 1000}`).join(", ")}:</p>
            <div className="ce">
              <div><span>{T.left}</span><MathLine raw={c.lhs} /><b>= {c.lhsValue}</b></div>
              <div className="ce-vs">≠</div>
              <div><span>{T.right}</span><MathLine raw={c.rhs} /><b>= {c.rhsValue}</b></div>
            </div>
            <p className="bad-text">{T.notEqual}</p>
          </div>
        );
      }
      case "example":
        return (
          <Example key={i} tag={tag} ex={tut.worked_example} T={T} />
        );
      case "replay":
        return (
          <div className="card replay" key={i}>
            <div className="card-tag">🎬 {tag}</div>
            <Replay
              question={t.question_text || t.question_math.join(", ")}
              wrongLine={breakLine !== null ? t.lines[breakLine] : undefined}
              wrongNote={tut.diagnosis}
              steps={solved.steps}
              answer={solved.final_answer}
              lessons={lessons}
              lang={lang}
              requestLesson={ensureLesson}
              labels={{ title: T.replayTitle, youWrote: T.youWrote, answer: T.answer, lessonLoading: T.lessonLoading, voiceLoading: T.voiceLoading, voiceDevice: T.voiceDevice, speed: T.speed, voiceLang: T.voiceLang, voiceWait: T.voiceWait, noVoice: T.noVoice }}
            />
          </div>
        );
      case "prereq":
        return <Prereq key={i} tag={tag} p={tut.prerequisite!} T={T} />;
      case "teacher":
        return <Teacher key={i} tut={tut} T={T} />;
    }
  }

  // ---------------------------------------------------------------- layout
  const elapsed = startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0;
  const waiting = stage && !error ? (
    <p className="pulse">{stage === "solving" ? T.stageSolving : T.stageHints}{elapsed >= 10 ? ` ${T.slow(elapsed)}` : ""}</p>
  ) : null;
  const working = (
    <div className="work">
      {(t.question_text || t.question_math[0]) && <div className="work-q">{t.question_text || <MathLine raw={t.question_math.join(", ")} />}</div>}
      {t.lines.map((l, i) => {
        const v = solved?.trace.verdicts[i];
        const reveal = phase === "tutor" && (cards.some((c) => c.k === "fixed" || c.k === "solution" || c.k === "found"));
        const cls = ["work-line", phase === "locate" ? "tappable" : "", highlight === i ? "highlight" : "", reveal && i === breakLine ? "broken" : "", reveal && v?.status === "ok" && breakLine !== null && i < breakLine ? "ok" : ""].join(" ");
        return (
          <button key={i} className={cls} onClick={() => tap(i)} disabled={phase !== "locate"}>
            <span className="ln">{i + 1}</span>
            <MathLine raw={l} />
            {reveal && i === breakLine && <span className="mark">✗</span>}
            {reveal && v?.status === "ok" && breakLine !== null && i < breakLine && <span className="mark okm">✓</span>}
          </button>
        );
      })}
    </div>
  );

  return (
    <main>
      <header>
        <div className="brand" onClick={reset}>
          <span className="logo">✦</span> ClassRoom Buddy
        </div>
        <div className="lang">
          <button className={lang === "en" ? "on" : ""} onClick={() => changeLang("en")}>English</button>
          <button className={lang === "hinglish" ? "on" : ""} onClick={() => changeLang("hinglish")}>Hinglish</button>
        </div>
      </header>

      {error && (
        <div className="error">
          {error.includes("providers") ? T.errorBusy : error}
          {(phase === "locate" || phase === "tutor") && (<>
            <button onClick={() => analyse(t, lang)}>{T.retry}</button>
            <button onClick={editWork}>{T.editWork}</button>
          </>)}
          <button onClick={() => setError(null)}>✕</button>
        </div>
      )}

      {phase === "start" && (
        <section className="start">
          <h1>{lang === "en" ? <>Where did your <em>thinking</em> slip?</> : <>Galti <em>kahan</em> hui?</>}</h1>
          <p className="sub">{T.tagline}</p>
          {/* No `capture`: it forces the camera and one shot. Without it, phones offer camera OR gallery (several pages). */}
          <label className="upload">
            {T.upload}
            <input type="file" accept="image/*" multiple onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} hidden />
          </label>
          <p className="muted">{T.uploadHint}</p>
          <button className="link" onClick={() => { reset(); setPhase("confirm"); }}>{T.typeInstead}</button>
          <h3>{T.orSample}</h3>
          <div className="samples">
            {SAMPLES.map((s) => (
              <button key={s.id} className="sample" onClick={() => { reset(); setImages([s.image]); setT(s.t); setPhase("confirm"); }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.image} alt={`${s.name}'s handwritten working`} />
                <b>{s.name}</b><span>{s.blurb}</span>
              </button>
            ))}
          </div>
          <p className="privacy">{T.privacy} {hasHistory && <button className="link" onClick={() => { forgetProfile(); location.reload(); }}>{T.forget}</button>}</p>
        </section>
      )}

      {phase === "reading" && (
        <section className="reading">
          <div className="pages">{/* eslint-disable-next-line @next/next/no-img-element */}{images.map((src, i) => <img key={i} src={src} alt={`page ${i + 1}`} className="scan" />)}</div>
          <p className="pulse">{images.length > 1 ? T.readingPages(images.length) : T.reading}</p>
        </section>
      )}

      {phase === "confirm" && (
        <section className="confirm">
          <h2>{T.confirmTitle}</h2>
          <p className="sub">{T.confirmSub}</p>
          <div className="confirm-grid">
            <div className="thumbs">
              {images.map((src, i) => (
                <figure key={i}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`page ${i + 1}`} className="thumb" />
                  {images.length > 1 && <figcaption>Page {i + 1}</figcaption>}
                </figure>
              ))}
              <label className={`upload small ${addingPage ? "busy" : ""}`}>
                {addingPage ? <span className="pulse">{T.readingMore}</span> : T.addPage}
                <input type="file" accept="image/*" multiple disabled={addingPage} onChange={(e) => { addPage(e.target.files); e.target.value = ""; }} hidden />
              </label>
            </div>
            <div className="fields">
              {t.unclear.length > 0 && <div className="card warn">{T.unclear} {t.unclear.join("; ")}</div>}
              <label>{T.question}<input value={t.question_text} onChange={(e) => setT({ ...t, question_text: e.target.value })} /></label>
              <label>{T.questionMath}
                {t.question_math.map((q, i) => (
                  <div className="edit-line" key={i}>
                    <input value={q} onChange={(e) => setT({ ...t, question_math: t.question_math.map((x, j) => (j === i ? e.target.value : x)) })} />
                    <span className="preview"><MathLine raw={q} /></span>
                  </div>
                ))}
              </label>
              <label>Type
                <select value={t.task} onChange={(e) => setT({ ...t, task: e.target.value as Task })}>
                  <option value="solve_equation">Solve an equation / pair of equations</option>
                  <option value="simplify">Simplify / expand</option>
                  <option value="prove_identity">Prove an identity</option>
                  <option value="other">Other (AP, statistics, geometry, word problem)</option>
                </select>
              </label>
              <div className="label">{T.working}</div>
              {t.lines.map((l, i) => (
                <div className="edit-line" key={i}>
                  <span className="ln">{i + 1}</span>
                  <input value={l} onChange={(e) => setT({ ...t, lines: t.lines.map((x, j) => (j === i ? e.target.value : x)) })} />
                  <span className="preview"><MathLine raw={l} /></span>
                  <button className="x" onClick={() => setT({ ...t, lines: t.lines.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
              <button className="link" onClick={() => setT({ ...t, lines: [...t.lines, ""] })}>{T.addLine}</button>
              <button className="primary big" onClick={confirm}>{T.confirmBtn}</button>
            </div>
          </div>
        </section>
      )}

      {(phase === "locate" || phase === "tutor") && (
        <section className="session">
          <div className="left">
            {phase === "locate" && (<><h2>{T.locateTitle}</h2><p className="sub">{T.locateSub}</p></>)}
            {working}
            {phase === "locate" && (
              <div className="row">
                <button onClick={() => tap("none")}>{T.noIdea}</button>
                <button onClick={skipToSolution}>{T.skip}</button>
              </div>
            )}
            {pendingTap !== null && !canJudge && waiting}
            {ready && (
              <details className="checks" open={showChecks} onToggle={(e) => setShowChecks((e.target as HTMLDetailsElement).open)}>
                <summary>🔍 {T.howChecked}</summary>
                <Checks solved={solved!} tut={tut!} lines={t.lines} T={T} />
              </details>
            )}
          </div>
          <div className="right">
            {phase === "tutor" && !canJudge && waiting}
            {ready && !verifiedBreak && !allCorrect && phase === "tutor" && <div className="card neutral small">⚠️ {T.aiJudged}</div>}
            {cards.map(renderCard)}
            {fixOpen && breakLine !== null && (
              <div className="card fix">
                <label>{T.fixPrompt(breakLine + 1)}
                  <div className="row">
                    <input autoFocus value={fixText} onChange={(e) => setFixText(e.target.value)} placeholder={t.lines[breakLine]} onKeyDown={(e) => e.key === "Enter" && submitFix()} />
                    <button className="primary" onClick={submitFix} disabled={!fixText.trim()}>{T.check}</button>
                  </div>
                </label>
                {fixText && <div className="preview"><MathLine raw={fixText} /></div>}
              </div>
            )}
            {showLadderActions && (
              <div className="actions">
                {!fixOpen && breakLine !== null && <button className="primary" onClick={() => { setFixOpen(true); setHighlight(breakLine); }}>{T.fixIt}</button>}
                {rungPos < ladder.length && <button onClick={nextRung}>{T.confused}</button>}
                {!cards.some((c) => c.k === "solution") && <button onClick={() => { push({ k: "solution" }, { k: "twin" }); setFixOpen(false); }}>{T.showSolution}</button>}
              </div>
            )}
            <div ref={feedEnd} />
            <div className="fab-space" />
          </div>
          {/* A side conversation, so it lives in its own layer (floating button + panel), not in the lesson's flow. */}
          {phase === "tutor" && solved && tut && (
            <DoubtBox
              t={t} solved={solved} tut={tut} lang={lang} T={T}
              unlocked={allCorrect || cards.some((c) => c.k === "solution" || c.k === "wrap")}
              hints={cards.flatMap((c) => (c.k === "rung" && (c.rung === "hint_where" || c.rung === "hint_what") ? [tut[c.rung]] : []))}
            />
          )}
        </section>
      )}
      <footer>Prototype for Seekho · answers are checked by code, explanations by AI · <a href="https://github.com/BelalRaza/ClassRoom-Buddy" target="_blank" rel="noreferrer">source</a></footer>
    </main>
  );
}

function Prereq({ tag, p, T }: { tag: string; p: NonNullable<TutorResult["prerequisite"]>; T: ReturnType<typeof uiText> }) {
  const [v, setV] = useState("");
  const [res, setRes] = useState<null | boolean>(null);
  const [shown, setShown] = useState(false);
  const check = () => {
    try { setRes(p.answer !== null && Math.abs(evalExpr(v) - p.answer) < 1e-6); } catch { setRes(false); }
  };
  return (
    <div className="card hint">
      <div className="card-tag">🧩 {tag}</div>
      <p>{p.question}</p>
      {p.answer !== null ? (
        <div className="row">
          <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && check()} />
          <button className="primary" onClick={check} disabled={!v.trim()}>{T.prereqCheck}</button>
        </div>
      ) : (
        !shown && <button onClick={() => setShown(true)}>{T.prereqReveal}</button>
      )}
      {res === true && <p className="good-text">{T.correct} {p.explain}</p>}
      {res === false && <p className="bad-text">{T.notQuite} {p.explain}</p>}
      {shown && <p>{p.explain}</p>}
    </div>
  );
}

/**
 * "Same idea, different numbers": the student tries it first (a worked example you only watch
 * is easy to nod along to). The answer is checked by code when it can be; the steps were
 * already traced by the checker on the server, so what is revealed is known to be correct.
 */
function Example({ tag, ex, T }: { tag: string; ex: TutorResult["worked_example"]; T: ReturnType<typeof uiText> }) {
  const [input, setInput] = useState("");
  const [res, setRes] = useState<boolean | null>(null);
  const [shown, setShown] = useState(false);
  const checkable = !!ex.solutions || (ex.verified && (ex.task === "simplify" || ex.task === "prove_identity") && !!ex.final);
  function check() {
    let ok = false;
    if (ex.solutions) {
      const a = parseAnswer(input, ex.variables);
      ok = !!a && sameSolutions(a, ex.solutions);
    } else {
      // Must equal the simplified form and actually be simpler than the question as written.
      ok = sameExpression(input, ex.final) && input.replace(/\s/g, "").length <= ex.final.replace(/\s/g, "").length + 2;
    }
    setRes(ok);
    setShown(true);
  }
  return (
    <div className="card hint">
      <div className="card-tag">🔁 {tag}</div>
      <p className="twin-q"><MathLineOrText text={ex.question} /></p>
      {!shown && checkable && (
        <>
          <p className="muted">{T.exTry}</p>
          <div className="row">
            <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && input.trim() && check()} placeholder={ex.solutions ? `${ex.variables[0]} = …` : "…"} />
            <button className="primary" disabled={!input.trim()} onClick={check}>{T.check}</button>
          </div>
          <button className="linkish" onClick={() => setShown(true)}>{T.exShow}</button>
        </>
      )}
      {!shown && !checkable && <button onClick={() => setShown(true)}>{T.exPaper}</button>}
      {res === true && <p className="good-text">{T.exRight}</p>}
      {res === false && <p className="bad-text">{T.exWrong}</p>}
      {shown && (
        <ol className="steps">
          {ex.steps.map((s, j) => (
            <li key={j} style={{ animationDelay: `${j * 0.6}s` }} className="reveal"><MathLine raw={s.math} /><span className="why">{s.say}</span></li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Questions arrive as prose ("Simplify: 3y^2 - 2y + 6y"); render the maths part after a colon with KaTeX. */
function MathLineOrText({ text }: { text: string }) {
  const m = /^(.*?:\s*)([^:]*[=^+\-*/][^:]*)$/.exec(text);
  if (!m || /[a-z]{4,}/i.test(m[2].replace(/sin|cos|tan|sqrt|theta/g, ""))) return <>{text}</>;
  return <>{m[1]}<MathLine raw={m[2].trim()} /></>;
}

/**
 * "Ask a doubt": the questions a student would hesitate to ask in class. Replies are Socratic and
 * every equation in them was checked by code on the server; the mini-check's answer is computed by code.
 */
const DOUBT_LIMIT = 5;
type DoubtItem = { q: string; a?: string; checked?: number; check?: { question: string; answer: number } | null; error?: boolean };

function DoubtBox({ t, solved, tut, lang, T, unlocked, hints }: {
  t: Transcription; solved: SolveResult; tut: TutorResult; lang: Lang; T: ReturnType<typeof uiText>; unlocked: boolean; hints: string[];
}) {
  const [items, setItems] = useState<DoubtItem[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  // Minimising only hides the panel; it stays mounted, so the conversation is kept for this problem.
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const used = items.filter((x) => x.a).length;
  const left = DOUBT_LIMIT - used;
  useEffect(() => { if (open) end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [items, busy, open]);
  useEffect(() => {
    if (!open) return;
    setUnread(false);
    if (window.innerWidth > 820) requestAnimationFrame(() => input.current?.focus()); // on phones, don't pop the keyboard up uninvited
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function ask(text: string) {
    const question = text.trim();
    if (!question || busy || left <= 0) return;
    setQ("");
    setBusy(true);
    const history = items.filter((x) => x.a).slice(-4).map((x) => ({ q: x.q, a: x.a! }));
    setItems((xs) => [...xs, { q: question }]);
    try {
      const r = await api.doubt(t, solved, { diagnosis: tut.diagnosis, title: tut.title, hints, unlocked }, history, question, lang);
      setItems((xs) => xs.map((x, i) => (i === xs.length - 1 ? { ...x, a: r.reply, checked: r.checkedClaims, check: r.check } : x)));
      if (!openRef.current) setUnread(true);
    } catch {
      setItems((xs) => xs.map((x, i) => (i === xs.length - 1 ? { ...x, error: true } : x)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className={`doubt-fab ${open ? "open" : ""}`} aria-expanded={open} aria-controls="doubt-panel" onClick={() => setOpen((o) => !o)}>
        {open ? "✕" : T.doubtFab}
        {unread && !open && <span className="dot" aria-label="new reply" />}
      </button>
      <div id="doubt-panel" className={`doubt-panel ${open ? "open" : ""}`} role="dialog" aria-label={T.doubtTitle} aria-hidden={!open}>
        <header>
          <b>{T.doubtTitle}</b>
          <button className="doubt-min" onClick={() => setOpen(false)} aria-label={T.doubtMinimise} title={T.doubtMinimise}>—</button>
        </header>
        <div className="doubt-msgs">
      {!items.length && <p className="muted">{T.doubtSub}</p>}
      {items.map((x, i) => (
        <div key={i} className="doubt-turn">
          <div className="doubt-q"><b>{T.doubtYou}:</b> {x.q}</div>
          {x.a && (
            <div className="doubt-a">
              <p>{x.a}</p>
              {!!x.checked && <span className="doubt-checked">{T.doubtChecked(x.checked)}</span>}
              {x.check && <MiniCheck c={x.check} T={T} />}
            </div>
          )}
          {x.error && <div className="doubt-a bad-text">{T.doubtFail}</div>}
        </div>
      ))}
      {busy && <p className="pulse">{T.doubtThinking}</p>}
          <div ref={end} />
        </div>
        <div className="doubt-input">
      {left > 0 ? (
        <>
          {!items.length && (
            <div className="chips">{T.doubtChips.map((c) => <button key={c} onClick={() => ask(c)} disabled={busy}>{c}</button>)}</div>
          )}
          <div className="row">
            <input ref={input} value={q} maxLength={400} placeholder={T.doubtPlaceholder} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask(q)} disabled={busy} />
            <button className="primary" onClick={() => ask(q)} disabled={busy || !q.trim()}>{T.doubtAsk}</button>
          </div>
          {used > 0 && <p className="muted small">{T.doubtLeft(left)}</p>}
        </>
      ) : (
        <p className="muted">{T.doubtLimit}</p>
      )}
        </div>
      </div>
    </>
  );
}

function MiniCheck({ c, T }: { c: { question: string; answer: number }; T: ReturnType<typeof uiText> }) {
  const [v, setV] = useState("");
  const [res, setRes] = useState<null | boolean>(null);
  const check = () => { try { setRes(Math.abs(evalExpr(v) - c.answer) < 1e-6); } catch { setRes(false); } };
  return (
    <div className="mini-check">
      <span>{T.doubtTry} {c.question}</span>
      <div className="row">
        <input value={v} onChange={(e) => { setV(e.target.value); setRes(null); }} onKeyDown={(e) => e.key === "Enter" && v.trim() && check()} />
        <button onClick={check} disabled={!v.trim()}>{T.check}</button>
      </div>
      {res === true && <p className="good-text">{T.correct}</p>}
      {res === false && <p className="bad-text">{T.notQuite}</p>}
    </div>
  );
}

/** For practice questions the code can't verify: show the answer, the student marks themselves honestly. */
function SelfCheck({ answer, T, onResult }: { answer: string; T: ReturnType<typeof uiText>; onResult: (ok: boolean) => void }) {
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(false);
  if (!shown) return <button onClick={() => setShown(true)}>{T.twinShow}</button>;
  return (
    <div>
      <p>{T.answer}: <b>{answer}</b></p>
      {!done && (
        <div className="row">
          <button className="primary" onClick={() => { setDone(true); onResult(true); }}>✓ {T.gotIt}</button>
          <button onClick={() => { setDone(true); onResult(false); }}>✗ {T.didnt}</button>
        </div>
      )}
    </div>
  );
}

function Teacher({ tut, T }: { tut: TutorResult; T: ReturnType<typeof uiText> }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="card teacher">
      <div className="card-tag">🤝 {T.teacherTitle}</div>
      <p>{T.teacherSub}</p>
      <blockquote>{tut.teacher_note}</blockquote>
      <button onClick={() => { navigator.clipboard?.writeText(tut.teacher_note); setCopied(true); }}>{copied ? T.copied : T.copy}</button>
    </div>
  );
}

function Checks({ solved, tut, lines, T }: { solved: SolveResult; tut: TutorResult; lines: string[]; T: ReturnType<typeof uiText> }) {
  const icon: Record<string, string> = { ok: "✓", broken: "✗", lost: "⚠ lost a solution", unchecked: "– not checkable", text: "words" };
  const failed = [...solved.llm.attempts, ...tut.llm.attempts].filter((a) => !a.ok);
  return (
    <div className="checks-body">
      <p>
        Mode: <b>{solved.trace.mode}</b>. {solved.task === "solve_equation" && <>Correct answer {solved.verified.answer ? "verified by substituting it back into the question" : "NOT verified"}: <b>{solved.final_answer}</b>. </>}
        Model solution steps {solved.verified.steps ? "checked line by line" : "not checkable"}.
        {solved.verified.addedRoots.length > 0 && <> Code found extra roots the AI missed: {solved.verified.addedRoots.join(", ")}.</>}
      </p>
      <table>
        <tbody>
          {lines.map((l, i) => {
            const v = solved.trace.verdicts[i];
            return <tr key={i} className={v?.status}><td>{i + 1}</td><td><MathLine raw={l} /></td><td>{icon[v?.status ?? "text"]}</td></tr>;
          })}
        </tbody>
      </table>
      <p>Diagnosis: <b>{tut.error_type}</b> · misconception <code>{tut.misconception_id}</code>{tut.counterexample && " · counterexample numbers computed by code"}</p>
      {solved.trace.notes.map((n, i) => <p key={i} className="small">{n}</p>)}
      <p className="small">Read by {solved.llm.model} · explained by {tut.llm.model}{failed.length > 0 && <> · fell back past: {failed.map((a) => `${a.model} (${a.error?.slice(0, 40)})`).join("; ")}</>}</p>
    </div>
  );
}
