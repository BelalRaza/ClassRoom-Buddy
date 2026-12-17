/**
 * Server-side pipeline: read → solve (verified) → trace → tutor (verified).
 * The LLM proposes; code disposes.
 */
import { askJson } from "./llm";
import { TRANSCRIBE_SYSTEM, solveSystem, tutorSystem, lessonSystem } from "./prompts";
import {
  trace, verifySolutions, scanRoots, findCounterexample, evalExpr, sameExpression, normalizeMath,
  type Task, type Solution,
} from "./mathcheck";
import type { Lang, Lesson, SolveResult, Transcription, TutorResult, TwinQuestion } from "./types";

const TASKS: Task[] = ["solve_equation", "simplify", "prove_identity", "other"];
const asTask = (t: unknown): Task => (TASKS.includes(t as Task) ? (t as Task) : "other");
const asStrings = (x: unknown): string[] => (Array.isArray(x) ? x.map(String).filter((s) => s.trim()) : []);

// ---------------------------------------------------------------- transcribe
export async function transcribe(images: { mime: string; base64: string }[], continuation = false) {
  const pages = images.length > 1 ? ` There are ${images.length} photos: pages of ONE answer, in order (page 1 first). Read them as one continuous list of lines; if two photos overlap, write the repeated lines only once.` : "";
  const cont = continuation ? " This photo CONTINUES working from an earlier page: the question is probably not on it, so leave question fields empty unless a question is clearly written, and transcribe only the lines on this photo." : "";
  const r = await askJson<any>({
    label: "transcribe",
    system: TRANSCRIBE_SYSTEM,
    user: `Transcribe this student's question and working. Remember: copy mistakes exactly, never fix them.${pages}${cont}`,
    images,
    validate: (d) => (Array.isArray(d?.lines) ? null : "missing lines"),
  });
  const d = r.data;
  const t: Transcription = {
    question_text: String(d.question_text ?? ""),
    question_math: asStrings(d.question_math),
    task: asTask(d.task),
    variables: asStrings(d.variables),
    lines: asStrings(d.lines),
    legibility: ["good", "partial", "poor"].includes(d.legibility) ? d.legibility : "partial",
    unclear: asStrings(d.unclear),
  };
  return { transcription: t, llm: { provider: r.provider, model: r.model, attempts: r.attempts } };
}

// ---------------------------------------------------------------- solve
function toSolutions(raw: unknown): Solution[] | null {
  if (!Array.isArray(raw)) return null;
  try {
    return raw.map((o) => Object.fromEntries(Object.entries(o as object).map(([k, v]) => [k, evalExpr(String(v))])));
  } catch {
    return null;
  }
}

export interface SolveInput { question_text: string; question_math: string[]; task: Task; lines: string[] }

export async function solve(input: SolveInput, lang: Lang): Promise<SolveResult> {
  const question = input.question_math.length ? input.question_math : [input.question_text];
  let addedRoots: number[] = [];
  let checkedAnswer = false;
  let checkedSteps = false;

  const r = await askJson<any>({
    label: "solve",
    system: solveSystem(lang),
    user: `Question: ${input.question_text}\nQuestion maths: ${JSON.stringify(input.question_math)}\nTask type (best guess): ${input.task}\nSolve it.`,
    validate: (d) => {
      if (!Array.isArray(d?.steps) || !d.steps.length) return "no steps";
      const task = asTask(d.task ?? input.task);
      checkedAnswer = checkedSteps = false;
      if (task === "solve_equation") {
        const sols = toSolutions(d.solutions);
        if (!sols || !sols.length) return "solutions not numeric";
        const { good, rejected } = verifySolutions(question, sols);
        if (rejected.length) return `answer ${JSON.stringify(d.solutions)} does not satisfy the question`;
        checkedAnswer = good.length > 0;
        const t = trace({ task, question, solutions: good, lines: d.steps.map((s: any) => String(s.math)) });
        if (t.breakIndex !== null && t.breakKind === "false-step") return `model's step ${t.breakIndex + 1} is false`;
        checkedSteps = t.checkedLines > 0;
      } else if (task === "simplify" || task === "prove_identity") {
        const t = trace({ task, question, lines: d.steps.map((s: any) => String(s.math)) });
        if (t.breakIndex !== null) return `model's step ${t.breakIndex + 1} is not equal to the original`;
        checkedSteps = checkedAnswer = t.checkedLines > 0;
      }
      return null;
    },
  });

  const d = r.data;
  const task = asTask(d.task ?? input.task);
  let solutions = task === "solve_equation" ? toSolutions(d.solutions) ?? [] : [];
  const variables = asStrings(d.variables).length ? asStrings(d.variables) : ["x"];

  // Independent check for one-variable equations: did the model miss a root?
  if (task === "solve_equation" && question.length === 1 && variables.length === 1) {
    const v = variables[0];
    const roots = scanRoots(normalizeMath(question[0]), v);
    const missing = roots.filter((x) => !solutions.some((s) => Math.abs(s[v] - x) < 1e-6));
    if (missing.length && roots.length <= 4) {
      addedRoots = missing;
      solutions = [...solutions, ...missing.map((x) => ({ [v]: x }))];
    }
  }

  const t = trace({ task, question, solutions, lines: input.lines });
  return {
    task, variables, solutions,
    final_answer: String(d.final_answer ?? ""),
    topic: String(d.topic ?? ""),
    steps: d.steps.map((s: any) => ({ math: String(s.math ?? ""), why: String(s.why ?? "") })),
    trace: t,
    verified: { answer: checkedAnswer, steps: checkedSteps, addedRoots },
    llm: { provider: r.provider, model: r.model, attempts: r.attempts },
  };
}

// ---------------------------------------------------------------- tutor
/** 1.3333 → "4/3", 2 → "2", 0.4142 → "0.414" */
export function niceNumber(x: number): string {
  if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x));
  for (let d = 2; d <= 12; d++) {
    const n = Math.round(x * d);
    if (Math.abs(x - n / d) < 1e-9) return `${n}/${d}`;
  }
  return String(Math.round(x * 1000) / 1000);
}

const showSolutions = (sols: Solution[]) =>
  sols.map((s) => Object.entries(s).map(([k, v]) => `${k} = ${niceNumber(v)}`).join(", ")).join(" or ");

function verifyTwin(raw: any, fallbackTask: Task): TwinQuestion | null {
  if (!raw?.question_text) return null;
  const task = TASKS.includes(raw.task) ? (raw.task as Task) : fallbackTask; // models write "Solve for x" here
  const question_math = asStrings(raw.question_math);
  const variables = asStrings(raw.variables).length ? asStrings(raw.variables) : ["x"];
  let answer: Solution[] | null = null;
  if (task === "solve_equation" && question_math.length) {
    const proposed = toSolutions(raw.answer);
    if (proposed && proposed.length) {
      const { good, rejected } = verifySolutions(question_math, proposed);
      if (!rejected.length && good.length) answer = good;
    }
    // The model's answer was wrong or missing: compute the truth ourselves.
    if (!answer && question_math.length === 1 && variables.length === 1) {
      const roots = scanRoots(normalizeMath(question_math[0]), variables[0]);
      if (roots.length && roots.length <= 4) answer = roots.map((x) => ({ [variables[0]]: x }));
    }
  }
  const display = answer
    ? showSolutions(answer)
    : Array.isArray(raw.answer) ? raw.answer.map((o: object) => Object.entries(o).map(([k, v]) => `${k} = ${v}`).join(", ")).join(" or ") : "";
  return { question_text: String(raw.question_text), question_math, task, variables, answer, answer_display: display };
}

export async function tutor(input: SolveInput, solved: SolveResult, lang: Lang): Promise<TutorResult> {
  const tr = solved.trace;
  const lineReport = input.lines
    .map((l, i) => `${i + 1}. ${l}   [checker: ${tr.verdicts[i]?.status ?? "text"}${tr.verdicts[i]?.note ? " – " + tr.verdicts[i].note : ""}]`)
    .join("\n");
  const verdict =
    tr.breakIndex !== null
      ? `The checker found the working breaks at line ${tr.breakIndex + 1} (${tr.breakKind}).`
      : tr.breakKind === "none"
        ? "The checker found the working fully correct."
        : "The checker could NOT verify this working (unsupported question type). Use your own judgement and set break_line.";

  const r = await askJson<any>({
    label: "tutor",
    system: tutorSystem(lang),
    user: `QUESTION: ${input.question_text}
QUESTION MATHS: ${JSON.stringify(input.question_math)}
STUDENT'S WORKING:
${lineReport}

${verdict}
CORRECT SOLUTION (${solved.final_answer}):
${solved.steps.map((s, i) => `${i + 1}. ${s.math}   (${s.why})`).join("\n")}`,
    validate: (d) => {
      if (!(d?.hint_where && d?.diagnosis && d?.title)) return "missing required fields";
      // A practice question with a wrong or non-unique answer is worse than none.
      if (solved.task === "solve_equation" && !verifyTwin(d.twin, solved.task)?.answer) return `twin question has no verifiable answer: ${JSON.stringify(d.twin).slice(0, 300)}`;
      return null;
    },
  });
  const d = r.data;

  // Counterexample numbers come from code, never from the model.
  let counterexample: TutorResult["counterexample"] = null;
  if (d.wrong_rule?.lhs && d.wrong_rule?.rhs) {
    const c = findCounterexample(String(d.wrong_rule.lhs), String(d.wrong_rule.rhs));
    if (c) counterexample = { lhs: String(d.wrong_rule.lhs), rhs: String(d.wrong_rule.rhs), ...c };
  }

  let prerequisite: TutorResult["prerequisite"] = null;
  if (d.prerequisite?.question) {
    let answer: number | null = null;
    try { answer = evalExpr(String(d.prerequisite.check_expr ?? "")); } catch { answer = null; }
    prerequisite = { question: String(d.prerequisite.question), answer: Number.isFinite(answer) ? answer : null, explain: String(d.prerequisite.explain ?? "") };
  }

  const aiLine = Number(d.break_line);
  return {
    error_type: ["slip", "bug", "gap", "none"].includes(d.error_type) ? d.error_type : "bug",
    misconception_id: String(d.misconception_id ?? "other"),
    title: String(d.title ?? ""),
    diagnosis: String(d.diagnosis ?? ""),
    praise_found: String(d.praise_found ?? ""),
    hint_where: String(d.hint_where ?? ""),
    hint_what: String(d.hint_what ?? ""),
    contradiction_intro: String(d.contradiction_intro ?? ""),
    counterexample,
    worked_example: verifyExample(d.worked_example, solved.task),
    prerequisite,
    twin: verifyTwin(d.twin, solved.task),
    common_mistakes: asStrings(d.common_mistakes).slice(0, 3),
    teacher_note: String(d.teacher_note ?? ""),
    all_correct_message: String(d.all_correct_message ?? ""),
    ai_break_line: Number.isInteger(aiLine) && aiLine >= 1 && aiLine <= input.lines.length ? aiLine - 1 : null,
    llm: { provider: r.provider, model: r.model, attempts: r.attempts },
  };
}

export { sameExpression };

// ---------------------------------------------------------------- worked example
/**
 * The worked example is shown as "this is how it's done", so a false step in it would teach the
 * wrong thing. Run it through the same checker as everything else; drop it if it fails.
 */
function verifyExample(raw: any, fallbackTask: Task): TutorResult["worked_example"] {
  const empty: TutorResult["worked_example"] = { question: "", question_math: [], task: fallbackTask, variables: [], steps: [], solutions: null, final: "", verified: false };
  if (!raw?.question || !Array.isArray(raw.steps) || !raw.steps.length) return empty;
  const steps = raw.steps.map((x: any) => ({ math: String(x.math ?? ""), say: String(x.say ?? "") })).filter((x: { math: string }) => x.math.trim());
  const task = TASKS.includes(raw.task) ? (raw.task as Task) : fallbackTask;
  const question_math = asStrings(raw.question_math);
  const variables = asStrings(raw.variables).length ? asStrings(raw.variables) : ["x"];
  const base = { question: String(raw.question), question_math, task, variables, steps, final: steps[steps.length - 1]?.math ?? "" };
  if (!question_math.length) return { ...base, solutions: null, verified: false };
  if (task === "solve_equation") {
    if (question_math.length !== 1 || variables.length !== 1) return { ...base, solutions: null, verified: false };
    const roots = scanRoots(normalizeMath(question_math[0]), variables[0]);
    if (!roots.length || roots.length > 4) return empty;
    const solutions = roots.map((r) => ({ [variables[0]]: r }));
    const t = trace({ task, question: question_math, solutions, lines: steps.map((x: { math: string }) => x.math) });
    if (t.breakIndex !== null) return empty; // a wrong worked example is worse than none
    return { ...base, solutions, verified: t.checkedLines > 0 };
  }
  if (task === "simplify" || task === "prove_identity") {
    const t = trace({ task, question: question_math, lines: steps.map((x: { math: string }) => x.math) });
    if (t.breakIndex !== null) return empty;
    return { ...base, solutions: null, verified: t.checkedLines > 0 };
  }
  return { ...base, solutions: null, verified: false };
}

// ---------------------------------------------------------------- lesson script
export async function lesson(input: SolveInput, solved: SolveResult, wrongLine: number | null, diagnosis: string, lang: Lang): Promise<Lesson> {
  const n = solved.steps.length;
  const r = await askJson<any>({
    label: "lesson",
    system: lessonSystem(lang),
    user: `QUESTION: ${input.question_text || input.question_math.join(", ")}
STUDENT'S WRONG LINE: ${wrongLine !== null ? input.lines[wrongLine] : "(none: they skipped to the solution)"}
WHAT WENT WRONG: ${diagnosis}
CORRECT STEPS (${n} of them; write exactly ${n} entries in "steps"):
${solved.steps.map((x, i) => `${i + 1}. ${x.math}   (${x.why})`).join("\n")}
FINAL ANSWER: ${solved.final_answer}`,
    validate: (d) => (d?.intro && d?.recap && Array.isArray(d?.steps) && d.steps.length === n ? null : `need intro, recap and exactly ${n} steps`),
  });
  const d = r.data;
  // The Devanagari copy is only for the voice. Use it only if it lines up step for step and really
  // is Devanagari; otherwise the Roman captions are spoken, as before.
  const sp = d.speech;
  const deva = (x: unknown) => typeof x === "string" && /[\u0900-\u097F]/.test(x);
  const speech = lang === "hinglish" && sp && deva(sp.intro) && deva(sp.recap) && Array.isArray(sp.steps) && sp.steps.length === n && sp.steps.every(deva)
    ? { intro: String(sp.intro), wrong: String(sp.wrong ?? ""), steps: sp.steps.map(String), recap: String(sp.recap) }
    : undefined;
  return {
    intro: String(d.intro), wrong: String(d.wrong ?? ""), steps: d.steps.map(String), recap: String(d.recap), speech,
    llm: { provider: r.provider, model: r.model, attempts: r.attempts },
  };
}
