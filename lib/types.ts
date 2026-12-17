import type { Task, Solution, TraceResult } from "./mathcheck";
import type { Attempt } from "./llm";

export type Lang = "en" | "hinglish";

export interface Transcription {
  question_text: string;
  question_math: string[];
  task: Task;
  variables: string[];
  lines: string[];
  legibility: "good" | "partial" | "poor";
  unclear: string[];
}

export interface Step { math: string; why: string }

export interface LLMInfo { provider: string; model: string; attempts: Attempt[] }

export interface SolveResult {
  task: Task;
  variables: string[];
  solutions: Solution[];
  final_answer: string;
  topic: string;
  steps: Step[];
  trace: TraceResult;
  /** What the code could independently confirm. */
  verified: { answer: boolean; steps: boolean; addedRoots: number[] };
  llm: LLMInfo;
}

export interface TwinQuestion {
  question_text: string;
  question_math: string[];
  task: Task;
  variables: string[];
  answer: Solution[] | null; // null → could not be verified, so the student self-checks
  answer_display: string;
}

export interface TutorResult {
  error_type: "slip" | "bug" | "gap" | "none";
  misconception_id: string;
  title: string;
  diagnosis: string;
  praise_found: string;
  hint_where: string;
  hint_what: string;
  contradiction_intro: string;
  counterexample: { lhs: string; rhs: string; scope: Solution; lhsValue: number; rhsValue: number } | null;
  worked_example: {
    question: string;
    question_math: string[];
    task: Task;
    variables: string[];
    steps: { math: string; say: string }[];
    /** Code-computed answer for checking the student's own attempt; null if not checkable. */
    solutions: Solution[] | null;
    final: string;
    verified: boolean;
  };
  prerequisite: { question: string; answer: number | null; explain: string } | null;
  twin: TwinQuestion | null;
  common_mistakes: string[];
  teacher_note: string;
  all_correct_message: string;
  /** 0-based line the AI thinks broke; only used when the code could not check. */
  ai_break_line: number | null;
  llm: LLMInfo;
}

/** Narration for the chalkboard replay: one entry per frame, maths written as spoken words. */
export interface Lesson {
  intro: string;
  wrong: string;
  steps: string[]; // same length as SolveResult.steps
  recap: string;
  /** Hinglish only: the same sentences with Hindi in Devanagari, for the voice (captions stay Roman). */
  speech?: { intro: string; wrong: string; steps: string[]; recap: string };
  llm: LLMInfo;
}
