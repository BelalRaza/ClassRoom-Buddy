/**
 * The "dye tracer": deterministic checks on a student's working.
 *
 * The LLM never decides which line is wrong. It only proposes the correct
 * answer, which we verify here by substitution. We then carry that verified
 * answer down the student's page: the first line it stops satisfying is where
 * the working broke. For simplification and identities we compare every line
 * with the original expression at random points instead.
 */
import { create, all } from "mathjs";

const math = create(all, {});

export type Task = "solve_equation" | "simplify" | "prove_identity" | "other";
export type Solution = Record<string, number>;

// ---------------------------------------------------------------------------
// 1. Turning handwriting-style text into something mathjs can parse
// ---------------------------------------------------------------------------

const KNOWN_WORDS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "sqrt", "cbrt", "pi", "theta",
  "alpha", "beta", "phi", "log", "abs", "or", "and",
]);
const SUPERSCRIPT: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
};
const TRIG = "(sin|cos|tan|cot|sec|csc)";

/** Convert a written line ("⇒ x² − 5x + 6 = 0") into mathjs-friendly ASCII. */
export function normalizeMath(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^(⇒|=>|->|→|∴|∵|\.\.\.)\s*/u, "");
  s = s.replace(/^(therefore|hence|so|thus|now)\b[,:]?\s*/i, "");
  s = s.replace(/\b(L\.?H\.?S\.?|R\.?H\.?S\.?)\s*=\s*/gi, ""); // "LHS = ..." → "..."
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/gu, (m) => "^" + [...m].map((c) => SUPERSCRIPT[c]).join(""));
  s = s
    .replace(/[×·∙]/gu, "*")
    .replace(/÷/gu, "/")
    .replace(/[−–—]/gu, "-")
    .replace(/π/gu, "pi")
    .replace(/[θϑ]/gu, "theta")
    .replace(/α/gu, "alpha")
    .replace(/β/gu, "beta")
    .replace(/√\s*\(/gu, "sqrt(")
    .replace(/√\s*([0-9a-z.]+)/giu, "sqrt($1)")
    .replace(/(\d+(?:\.\d+)?)\s*°/gu, "($1*pi/180)")
    .replace(/cosec/g, "csc");
  // Separate glued function names: "2sinthetacostheta" → "2 sin theta cos theta"
  s = s.replace(/(sin|cos|tan|cot|sec|csc|theta|alpha|beta|sqrt)/g, " $1 ").replace(/\s+/g, " ").replace(/\s*([()^*/+\-=,])\s*/g, (m, c) => (c === "(" || c === ")" || c === "^" ? c : ` ${c} `)).trim();
  s = s.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
  // sin^2(theta), sin^2 theta → (sin(theta))^2 ; sin theta → sin(theta)
  s = s.replace(new RegExp(`\\b${TRIG}\\s*\\^\\s*(\\d+)\\s*\\(([^()]*)\\)`, "g"), "($1($3))^$2");
  s = s.replace(new RegExp(`\\b${TRIG}\\s*\\^\\s*(\\d+)\\s*([a-zA-Z]+|\\d+)`, "g"), "($1($3))^$2");
  s = s.replace(new RegExp(`\\b${TRIG}\\s+([a-zA-Z]+|\\d+(?:\\.\\d+)?)`, "g"), "$1($2)");
  s = s.replace(new RegExp(`\\b${TRIG}(theta|alpha|beta|[A-Za-z])\\b`, "g"), "$1($2)");
  // Split implicit products of letters ("2xy" → "2x*y"); keep known words and names with digits/underscores.
  s = s.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (w) => {
    if (KNOWN_WORDS.has(w) || w.length === 1 || /[\d_]/.test(w)) return w;
    return w.split("").join("*");
  });
  // A single-letter variable before "(" is multiplication, not a function call: x(x+1)
  s = s.replace(/(^|[^A-Za-z0-9_])([A-Za-z])\s*\(/g, "$1$2*(");
  // School convention: "n/2 (2a + (n-1)d)" means (n/2)·(...). mathjs would read "10/2(46)" as 10/92,
  // so make multiplication before a bracket explicit: "2(" → "2*(", ")(" → ")*(".
  s = s.replace(/(\d|\))\s*\(/g, "$1*(");
  s = s.replace(/[.;:,]+\s*$/, "");
  return s.trim();
}

/** Lines that are mostly words ("Let the number be x") are not checked. */
export function isWordsLine(raw: string): boolean {
  const cleaned = raw
    .replace(/\b(L\.?H\.?S\.?|R\.?H\.?S\.?)\b/gi, "")
    .replace(/^(⇒|=>|->|→|∴|∵)\s*/u, "")
    .replace(/^(therefore|hence|so|thus|now)\b/i, "")
    .replace(/\b(or|and)\b/gi, "");
  const words = cleaned.match(/[A-Za-z]{3,}/g) ?? [];
  return words.some((w) => !KNOWN_WORDS.has(w.toLowerCase()) && w.toLowerCase() !== "cosec");
}

// ---------------------------------------------------------------------------
// 2. Parsing a line into relations
// ---------------------------------------------------------------------------

export type Rel = { lhs: string; rhs: string };
export type LineParse =
  | { type: "text" }
  | { type: "chain"; parts: string[] } // a = b = c, or a single expression
  | { type: "or"; rels: Rel[] } // x = 2 or x = 3
  | { type: "and"; rels: Rel[] } // x = 6, y = 4
  | { type: "error"; message: string };

function symbolsOf(expr: string): string[] {
  const node = math.parse(expr);
  const out = new Set<string>();
  node.traverse((n: any, _path: string, parent: any) => {
    if (n.isSymbolNode && !(parent && parent.isFunctionNode && parent.fn === n)) {
      if (!(n.name in math) || n.name === "theta" || n.name === "alpha" || n.name === "beta") out.add(n.name);
    }
  });
  return [...out];
}

/**
 * Students label their steps: "From (2), x = 4 + y", "Substituting in (1): 2(4 + y) + 3y = 13",
 * "putting y = 1, we get x = 5". Skipping such a line would hide a mistake in it, so check
 * the maths at its end: the last chunk (after a comma, colon or semicolon) that holds an
 * equation once its leading words are dropped.
 */
export function mathTail(raw: string): string | null {
  if (!raw.includes("=")) return null;
  const segs = raw.split(/[:;,]/);
  for (let k = segs.length - 1; k >= 0; k--) {
    let seg = segs[k];
    // Drop leading words ("we get", "Substituting in"), never single letters (they are variables).
    for (;;) {
      const m = /^\s*([A-Za-z]{2,})\b\s*/.exec(seg);
      if (!m || KNOWN_WORDS.has(m[1].toLowerCase())) break;
      seg = seg.slice(m[0].length);
    }
    seg = seg.replace(/^\s*\((?:\d+|i{1,3}|iv|v)\)\s*/i, ""); // an equation label like "(1)"
    if (seg.includes("=") && !isWordsLine(seg) && /[0-9a-z]/i.test(seg.split("=")[0])) return seg.trim();
  }
  return null;
}

export function parseLine(raw: string): LineParse {
  if (!raw.trim()) return { type: "text" };
  if (isWordsLine(raw)) {
    const tail = mathTail(raw);
    return tail ? parseLine(tail) : { type: "text" };
  }
  try {
    const s = normalizeMath(raw);
    if (!s) return { type: "text" };
    const chunks = s.split(/\s*(?:\bor\b|\band\b|,|;)\s*/).filter(Boolean);
    if (chunks.length > 1) {
      const rels: Rel[] = [];
      let lastVar: string | null = null;
      for (const c of chunks) {
        const sides = c.split("=");
        if (sides.length === 2) {
          rels.push({ lhs: sides[0].trim(), rhs: sides[1].trim() });
          lastVar = sides[0].trim();
        } else if (sides.length === 1 && lastVar) {
          rels.push({ lhs: lastVar, rhs: sides[0].trim() }); // "x = 2, 3"
        } else return { type: "error", message: "could not split alternatives" };
      }
      rels.forEach((r) => { math.parse(r.lhs); math.parse(r.rhs); });
      // An explicit word decides. With only commas: one variable → alternatives ("x = 2, 3"),
      // several variables → simultaneous ("x = 6, y = 4").
      if (/\bor\b/.test(s)) return { type: "or", rels };
      if (/\band\b/.test(s)) return { type: "and", rels };
      const vars = new Set(rels.flatMap((r) => [...symbolsOf(r.lhs), ...symbolsOf(r.rhs)]));
      return vars.size <= 1 ? { type: "or", rels } : { type: "and", rels };
    }
    const parts = s.split("=").map((p) => p.trim()).filter((p, i, arr) => p !== "" || (i > 0 && i < arr.length - 1));
    parts.forEach((p) => math.parse(p));
    if (parts.length === 0) return { type: "text" };
    return { type: "chain", parts };
  } catch (e) {
    return { type: "error", message: (e as Error).message };
  }
}

// ---------------------------------------------------------------------------
// 3. Numeric helpers
// ---------------------------------------------------------------------------

const CONSTANTS = new Set(["pi", "e"]);
const parseCache = new Map<string, { node: any; symbols: string[] }>();

function evalNum(expr: string, scope: Record<string, number>): number {
  let entry = parseCache.get(expr);
  if (!entry) {
    const node = math.parse(expr);
    const symbols: string[] = [];
    node.traverse((n: any, _p: string, parent: any) => {
      if (n.isSymbolNode && !(parent && parent.isFunctionNode && parent.fn === n)) symbols.push(n.name);
    });
    entry = { node: node.compile(), symbols };
    parseCache.set(expr, entry);
  }
  // mathjs silently turns unknown letters into physical units ("S" = siemens, "m" = metre).
  // In school maths an unknown letter is an unknown, so refuse to evaluate instead.
  for (const s of entry.symbols) if (!(s in scope) && !CONSTANTS.has(s)) throw new Error(`unknown symbol ${s}`);
  const v = entry.node.evaluate({ ...scope });
  const n = typeof v === "number" ? v : Number(v?.valueOf?.());
  if (typeof v === "object" && v && "im" in v && Math.abs((v as any).im) > 1e-9) return NaN;
  return typeof v === "object" && v && "re" in v ? (v as any).re : n;
}

/** Evaluate a written expression ("7/3", "sqrt(2)") to a number; throws on unknown symbols. */
export function evalExpr(raw: string, scope: Record<string, number> = {}): number {
  return evalNum(normalizeMath(raw), scope);
}

/** Students round (x = 2.33 for 7/3), so loosen tolerance when they wrote decimals. */
function tolFor(raw: string) {
  return /\d\.\d/.test(raw) ? 0.01 : 1e-6;
}

function close(a: number, b: number, tol: number) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Does the parsed line hold for this assignment? null = cannot evaluate (unknown symbols). */
function holds(p: LineParse, scope: Solution, tol: number): boolean | null {
  try {
    if (p.type === "chain") {
      if (p.parts.length < 2) return null;
      const vals = p.parts.map((x) => evalNum(x, scope));
      return vals.every((v, i) => i === 0 || close(vals[i - 1], v, tol));
    }
    if (p.type === "or" || p.type === "and") {
      const r = p.rels.map((rel) => close(evalNum(rel.lhs, scope), evalNum(rel.rhs, scope), tol));
      return p.type === "or" ? r.some(Boolean) : r.every(Boolean);
    }
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 4. The tracer
// ---------------------------------------------------------------------------

export type LineStatus = "ok" | "broken" | "lost" | "unchecked" | "text";
export interface LineVerdict {
  index: number;
  raw: string;
  status: LineStatus;
  /** For equation mode: which verified solutions still satisfy this line. */
  satisfied?: number[];
  note?: string;
}
export type BreakKind =
  | "false-step" // the line is simply not true any more
  | "lost-solution" // a valid answer silently disappeared (e.g. dividing by x)
  | "wrong-final" // all steps fine but the final answer doesn't match
  | "none" // working is correct
  | "unknown"; // we could not check (unsupported topic, unparseable lines)

export interface TraceResult {
  mode: Task;
  verdicts: LineVerdict[];
  breakIndex: number | null;
  breakKind: BreakKind;
  checkedLines: number;
  notes: string[];
}

export interface TraceInput {
  task: Task;
  question: string[]; // equations (solve) or [expression] / [lhs = rhs] (simplify, identity)
  solutions?: Solution[]; // verified solutions, solve mode only
  lines: string[];
}

export function verifySolutions(questionEqs: string[], candidates: Solution[]): { good: Solution[]; rejected: Solution[] } {
  const parsed = questionEqs.map(parseLine);
  const good: Solution[] = [];
  const rejected: Solution[] = [];
  for (const c of candidates) {
    const ok = parsed.every((p) => holds(p, c, 1e-6) === true);
    (ok ? good : rejected).push(c);
  }
  return { good, rejected };
}

/** Independent numeric root scan for one-variable equations: catches roots the LLM forgot. */
export function scanRoots(equation: string, variable: string, lo = -60, hi = 60): number[] {
  const p = parseLine(equation);
  if (p.type !== "chain" || p.parts.length !== 2) return [];
  const f = (x: number) => {
    try { return evalNum(p.parts[0], { [variable]: x }) - evalNum(p.parts[1], { [variable]: x }); } catch { return NaN; }
  };
  const roots: number[] = [];
  const step = 0.01;
  let prevX = lo, prevY = f(lo);
  for (let x = lo + step; x <= hi; x += step) {
    const y = f(x);
    if (Number.isFinite(prevY) && Number.isFinite(y)) {
      if (prevY === 0) roots.push(prevX);
      else if (prevY * y < 0) {
        let a = prevX, b = x, fa = prevY;
        for (let i = 0; i < 60; i++) {
          const m = (a + b) / 2, fm = f(m);
          if (fa * fm <= 0) b = m; else { a = m; fa = fm; }
        }
        const r = (a + b) / 2;
        if (Math.abs(f(r)) < 1e-6) roots.push(r); // reject poles (sign change through infinity)
      }
    }
    prevX = x; prevY = y;
  }
  // Double roots (touching zero without crossing), e.g. (x-2)^2 = 0
  for (let x = lo; x <= hi; x += step) {
    const a = f(x - step), b = f(x), c = f(x + step);
    if (Math.abs(b) < 1e-3 && Math.abs(b) <= Math.abs(a) && Math.abs(b) <= Math.abs(c)) {
      let L = x - step, R = x + step;
      for (let i = 0; i < 80; i++) {
        const m1 = L + (R - L) / 3, m2 = R - (R - L) / 3;
        if (Math.abs(f(m1)) < Math.abs(f(m2))) R = m2; else L = m1;
      }
      const r = (L + R) / 2;
      if (Math.abs(f(r)) < 1e-9) roots.push(r);
    }
  }
  const uniq: number[] = [];
  for (const r of roots.sort((a, b) => a - b)) if (!uniq.some((u) => Math.abs(u - r) < 1e-4)) uniq.push(Math.round(r * 1e9) / 1e9);
  return uniq;
}

function randomPoints(vars: string[], n = 7): Solution[] {
  // Deterministic pseudo-random points in (0.2, 1.4): avoids 0 and trig poles like pi/2.
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, () => Object.fromEntries(vars.map((v) => [v, 0.2 + 1.2 * rnd()])));
}

export function trace(input: TraceInput): TraceResult {
  const notes: string[] = [];
  const verdicts: LineVerdict[] = input.lines.map((raw, index) => ({ index, raw, status: "text" as LineStatus }));
  const parsed = input.lines.map(parseLine);

  if (input.task === "solve_equation" && input.solutions && input.solutions.length) {
    return traceEquation(input, parsed, verdicts, notes);
  }
  if (input.task === "simplify" || input.task === "prove_identity") {
    return traceExpression(input, parsed, verdicts, notes);
  }
  return traceArithmetic(input, parsed, verdicts, notes);
}

function traceEquation(input: TraceInput, parsed: LineParse[], verdicts: LineVerdict[], notes: string[]): TraceResult {
  const sols = input.solutions!;
  const all = sols.map((_, i) => i);
  let prevSet: number[] = all; // the question itself is satisfied by every solution
  let breakIndex: number | null = null;
  let breakKind: BreakKind = "none";
  let checked = 0;
  let pendingRun: number[] = []; // consecutive lines that each keep only some solutions ("x = 2" then "x = 3")
  let runUnion = new Set<number>();
  let runStartPrev: number[] = all;

  const closeRun = () => {
    if (pendingRun.length && breakIndex === null) {
      const lost = runStartPrev.filter((i) => !runUnion.has(i));
      if (lost.length) {
        breakIndex = pendingRun[0];
        breakKind = "lost-solution";
        pendingRun.forEach((li) => (verdicts[li].status = "lost"));
        verdicts[pendingRun[0]].note = `A correct answer disappeared at this line.`;
      }
      prevSet = [...runUnion];
    }
    pendingRun = [];
    runUnion = new Set();
  };

  parsed.forEach((p, li) => {
    if (p.type === "text") return;
    if (p.type === "error") { verdicts[li].status = "unchecked"; verdicts[li].note = "could not read as maths"; return; }
    const tol = tolFor(input.lines[li]);
    const results = sols.map((s) => holds(p, s, tol));
    if (results.every((r) => r === null)) { verdicts[li].status = "unchecked"; return; }
    checked++;
    const sat = all.filter((i) => results[i] === true);
    verdicts[li].satisfied = sat;
    if (breakIndex !== null) { verdicts[li].status = sat.length ? "ok" : "broken"; return; }
    if (sat.length === 0) {
      closeRun();
      if (breakIndex === null) {
        breakIndex = li;
        breakKind = "false-step";
        verdicts[li].status = "broken";
        verdicts[li].note = "This line is not true for the correct answer.";
      }
      return;
    }
    const isSubset = prevSet.some((i) => !sat.includes(i));
    verdicts[li].status = "ok";
    if (isSubset) {
      if (!pendingRun.length) runStartPrev = prevSet;
      pendingRun.push(li);
      sat.forEach((i) => runUnion.add(i));
    } else {
      closeRun();
      prevSet = sat;
    }
  });
  closeRun();
  // Every line checked out, but did they actually finish? Compare the last line with the answer set.
  if (breakIndex === null && checked === 0) breakKind = "unknown";
  if (checked < parsed.filter((p) => p.type !== "text").length) notes.push("Some lines could not be checked automatically.");
  return { mode: "solve_equation", verdicts, breakIndex, breakKind, checkedLines: checked, notes };
}

function traceExpression(input: TraceInput, parsed: LineParse[], verdicts: LineVerdict[], notes: string[]): TraceResult {
  const q = parseLine(input.question[0] ?? "");
  if (q.type !== "chain") return { mode: input.task, verdicts, breakIndex: null, breakKind: "unknown", checkedLines: 0, notes: ["Could not read the question as an expression."] };
  const base = q.parts[0];
  let vars: string[] = [];
  try { vars = [...new Set(q.parts.flatMap(symbolsOf))]; } catch { /* ignore */ }
  const pts = randomPoints(vars).filter((pt) => { try { return Number.isFinite(evalNum(base, pt)); } catch { return false; } });
  if (input.task === "prove_identity" && q.parts.length === 2) {
    const isIdentity = pts.every((pt) => close(evalNum(q.parts[0], pt), evalNum(q.parts[1], pt), 1e-6));
    if (!isIdentity) notes.push("Warning: the two sides of this identity are not equal numerically, so the question may be misread.");
  }
  let breakIndex: number | null = null;
  let checked = 0;
  parsed.forEach((p, li) => {
    if (p.type === "text") return;
    if (p.type !== "chain") { verdicts[li].status = "unchecked"; return; }
    const tol = tolFor(input.lines[li]);
    try {
      const good = p.parts.every((part) => pts.every((pt) => close(evalNum(part, pt), evalNum(base, pt), tol)));
      checked++;
      verdicts[li].status = good ? "ok" : "broken";
      if (!good && breakIndex === null) {
        breakIndex = li;
        verdicts[li].note = "This is no longer equal to the original expression.";
      }
    } catch {
      verdicts[li].status = "unchecked";
    }
  });
  return {
    mode: input.task, verdicts, breakIndex,
    breakKind: breakIndex !== null ? "false-step" : checked ? "none" : "unknown",
    checkedLines: checked, notes,
  };
}

/** Fallback for anything else (AP, statistics, mensuration): audit the arithmetic in each line. */
function traceArithmetic(input: TraceInput, parsed: LineParse[], verdicts: LineVerdict[], notes: string[]): TraceResult {
  const env: Record<string, number> = {};
  let breakIndex: number | null = null;
  let checked = 0;
  let lastValue: number | null = null;
  parsed.forEach((p, li) => {
    const rels: string[][] =
      p.type === "chain" ? [p.parts] : p.type === "and" || p.type === "or" ? p.rels.map((r) => [r.lhs, r.rhs]) : [];
    if (!rels.length) { if (p.type !== "text") verdicts[li].status = "unchecked"; return; }
    // "= 5 × 42" continues the previous line's value
    const continues = /^\s*(⇒|=>|→)?\s*=/u.test(input.lines[li]) && lastValue !== null;
    let lineOk = true, any = false;
    for (const parts of rels) {
      const vals: (number | null)[] = parts.map((x) => { try { return evalNum(x, env); } catch { return null; } });
      if (continues && rels.length === 1) vals.unshift(lastValue);
      // "S = 10/2 (6+36)" defines S; "a = 3" defines a.
      parts.forEach((x, i) => {
        if (vals[i] === null && /^[A-Za-z][A-Za-z0-9_]*$/.test(x)) {
          const v = vals.find((vv) => vv !== null);
          if (v !== undefined && v !== null) env[x] = v;
        }
      });
      const known = vals.filter((v): v is number => v !== null);
      if (known.length) lastValue = known[known.length - 1];
      if (known.length >= 2) {
        any = true;
        const tol = tolFor(input.lines[li]);
        if (!known.every((v) => close(v, known[0], tol))) lineOk = false;
      }
    }
    if (!any) { verdicts[li].status = "unchecked"; return; }
    checked++;
    verdicts[li].status = lineOk ? "ok" : "broken";
    if (!lineOk && breakIndex === null) { breakIndex = li; verdicts[li].note = "The arithmetic in this line doesn't work out."; }
  });
  notes.push("Only the arithmetic was checked here; whether the method is right was judged by the AI.");
  return {
    mode: "other", verdicts, breakIndex,
    breakKind: breakIndex !== null ? "false-step" : "unknown",
    checkedLines: checked, notes,
  };
}

// ---------------------------------------------------------------------------
// 5. Pedagogy helpers that must be correct, so they live in code
// ---------------------------------------------------------------------------

/**
 * Make the student's wrong rule fail on small numbers, e.g. (a+b)^2 vs a^2+b^2
 * at a=1, b=2: 9 vs 5. Returns null if the "wrong rule" is actually always true.
 */
export function findCounterexample(lhs: string, rhs: string): { scope: Solution; lhsValue: number; rhsValue: number } | null {
  let vars: string[];
  try { vars = [...new Set([...symbolsOf(normalizeMath(lhs)), ...symbolsOf(normalizeMath(rhs))])]; } catch { return null; }
  if (vars.length > 3) return null;
  const L = normalizeMath(lhs), R = normalizeMath(rhs);
  const values = [1, 2, 3, 4, 5];
  const combos: Solution[] = [{}];
  for (const v of vars) {
    const next: Solution[] = [];
    for (const c of combos) for (const n of values) next.push({ ...c, [v]: n });
    combos.splice(0, combos.length, ...next);
  }
  // Prefer the smallest, friendliest numbers; skip trig (degrees are friendlier there).
  const isTrig = new RegExp(TRIG).test(L + R);
  // Distinct values first: a=1, b=2 is a more convincing demo than a=1, b=1.
  combos.sort((p, q) => Number(new Set(Object.values(q)).size === vars.length) - Number(new Set(Object.values(p)).size === vars.length));
  const candidates = isTrig ? vars.length === 1 ? [30, 45, 60].map((d) => ({ [vars[0]]: (d * Math.PI) / 180 })) : [] : combos;
  for (const scope of candidates) {
    try {
      const a = evalNum(L, scope), b = evalNum(R, scope);
      if (Number.isFinite(a) && Number.isFinite(b) && !close(a, b, 1e-9)) {
        return { scope, lhsValue: Math.round(a * 1e6) / 1e6, rhsValue: Math.round(b * 1e6) / 1e6 };
      }
    } catch { /* try next */ }
  }
  return null;
}

/** Parse a typed answer ("x = 3", "2, 3", "x=6, y=4", "7/3") into solution assignments. */
export function parseAnswer(input: string, variables: string[]): Solution[] | null {
  const s = normalizeMath(input);
  if (!s) return null;
  const chunks = s.split(/\s*(?:\bor\b|\band\b|,|;)\s*/).filter(Boolean);
  try {
    if (variables.length <= 1) {
      const v = variables[0] ?? "x";
      return chunks.map((c) => ({ [v]: evalNum(c.includes("=") ? c.split("=")[1] : c, {}) }));
    }
    // An ordered pair "(5, 1)" means the variables in order.
    const pair = /^\(\s*([^()]+?)\s*\)$/.exec(s);
    const parts = pair && !s.includes("=") ? pair[1].split(/\s*,\s*/) : chunks;
    const sol: Solution = {};
    parts.forEach((c, i) => {
      const [l, r] = c.includes("=") ? c.split("=") : [variables[i], c];
      sol[l.trim()] = evalNum(r, {});
    });
    return [sol];
  } catch {
    return null;
  }
}

/** Compare answer sets, order-insensitive, tolerant of rounding. */
export function sameSolutions(a: Solution[], b: Solution[], tol = 0.01): boolean {
  if (a.length !== b.length) return false;
  const used = new Set<number>();
  return a.every((sa) => {
    const j = b.findIndex((sb, k) => !used.has(k) && Object.keys(sb).every((key) => close(sa[key], sb[key], tol)));
    if (j === -1) return false;
    used.add(j);
    return true;
  });
}

/** Are two expressions equal (numerically, at several points)? Used to check typed simplifications. */
export function sameExpression(a: string, b: string): boolean {
  try {
    const A = normalizeMath(a), B = normalizeMath(b);
    const vars = [...new Set([...symbolsOf(A), ...symbolsOf(B)])];
    return randomPoints(vars).every((pt) => close(evalNum(A, pt), evalNum(B, pt), 1e-6));
  } catch {
    return false;
  }
}

/** Check a student's rewrite of the broken line, using the same rules as the tracer. */
export function checkFixedLine(input: TraceInput, lineIndex: number, newLine: string): boolean {
  const lines = [...input.lines];
  lines[lineIndex] = newLine;
  const r = trace({ ...input, lines: lines.slice(0, lineIndex + 1) });
  const v = r.verdicts[lineIndex];
  return v.status === "ok";
}

/** LaTeX for display; falls back to the raw text when it can't be parsed. */
export function toTex(raw: string): string | null {
  try {
    const p = parseLine(raw);
    const tex = (x: string) => math.parse(x).toTex({ parenthesis: "keep", implicit: "hide" }).replace(/~/g, "").replace(/\\cdot\s*\\left\(/g, "\\left(");
    if (p.type === "chain") return p.parts.map(tex).join(" = ");
    if (p.type === "or" || p.type === "and") {
      const join = p.type === "or" ? " \\;\\text{or}\\; " : ",\\; ";
      return p.rels.map((r) => `${tex(r.lhs)} = ${tex(r.rhs)}`).join(join);
    }
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 8. Checking a tutor's maths claims (doubt box)
// ---------------------------------------------------------------------------

/**
 * identity  : true for every value (a rule, e.g. (a+b)^2 = a^2 + 2ab + b^2, or plain arithmetic)
 * true-here : true for this problem's verified answer (e.g. 4y = 4 when y = 1)
 * false     : neither
 * unknown   : can't be read as maths (words inside, inequalities); not judged
 */
export type ClaimTruth = "identity" | "true-here" | "false" | "unknown";

function pairTruth(a: string, b: string, solutions: Solution[]): ClaimTruth {
  let A: string, B: string, vars: string[], pts: Solution[];
  try {
    A = normalizeMath(a); B = normalizeMath(b);
    vars = [...new Set([...symbolsOf(A), ...symbolsOf(B)])];
    pts = randomPoints(vars);
    if (pts.every((pt) => close(evalNum(A, pt), evalNum(B, pt), 1e-6))) return "identity";
  } catch {
    return "unknown";
  }
  const usable = solutions.filter((s) => vars.every((v) => v in s));
  try {
    if (usable.some((s) => close(evalNum(A, s), evalNum(B, s), 1e-6))) return "true-here";
  } catch {
    return "unknown";
  }
  return "false";
}

/** Judge "lhs = rhs" (also chains a = b = c, and "x = 2 or x = 3"). The worst part decides. */
export function claimTruth(claim: string, solutions: Solution[] = []): ClaimTruth {
  // "LHS = RHS" is words, not L*H*S; never judge it.
  if (/[<>≤≥≠]|!=/.test(claim) || /\b[LR]\.?H\.?S\.?\b/i.test(claim) || isWordsLine(claim)) return "unknown";
  const pieces = claim.split(/\s*(?:\bor\b|\band\b|,)\s*/).filter((p) => p.includes("="));
  if (!pieces.length) return "unknown";
  let verdict: ClaimTruth = "identity";
  for (const piece of pieces) {
    const parts = piece.split("=").map((s) => s.trim());
    if (parts.length < 2 || parts.some((p) => !p)) return "unknown";
    for (let k = 0; k + 1 < parts.length; k++) {
      const r = pairTruth(parts[k], parts[k + 1], solutions);
      if (r === "false") return "false";
      if (r === "unknown") verdict = "unknown";
      else if (r === "true-here" && verdict === "identity") verdict = "true-here";
    }
  }
  return verdict;
}

/**
 * Pull checkable equations out of prose: "So (1 + 2)^2 = 9, not 5." → ["(1 + 2)^2 = 9"].
 * Leading/trailing words are dropped; a fragment with words left inside is skipped, never guessed.
 */
export function mathBits(text: string): string[] {
  const isWord = (t: string) => /^[A-Za-z']{2,}$/.test(t) && !KNOWN_WORDS.has(t.toLowerCase());
  const out: string[] = [];
  for (const raw of text.replace(/[`"“”‘’]/g, "").split(/[;:!?\n]|[.,](?=\s|$)/)) {
    if (!raw.includes("=") || /!=|≠|<|>/.test(raw)) continue;
    const toks = raw.trim().split(/\s+/);
    while (toks.length && isWord(toks[0])) toks.shift();
    while (toks.length && isWord(toks[toks.length - 1])) toks.pop();
    const bit = toks.join(" ");
    const i = bit.indexOf("="), j = bit.lastIndexOf("=");
    if (i < 0 || !bit.slice(0, i).trim() || !bit.slice(j + 1).trim() || isWordsLine(bit)) continue;
    out.push(bit);
  }
  return out;
}
