/** Run the solve + tutor pipeline on a text case from the terminal: npx tsx scripts/try-pipeline.ts */
import { readFileSync } from "fs";
for (const l of readFileSync(".env.local", "utf8").split("\n")) { const i = l.indexOf("="); if (i > 0) process.env[l.slice(0, i)] ??= l.slice(i + 1); }
import { solve, tutor, lesson } from "../lib/pipeline";

const cases: Record<string, any> = {
  t1: { question_text: "Solve for x: (x + 3)² = x² + 3x + 18", question_math: ["(x+3)^2 = x^2 + 3x + 18"], task: "solve_equation", lines: ["x² + 9 = x² + 3x + 18", "9 = 3x + 18", "3x = −9", "x = −3"] },
  arjun: { question_text: "Solve by factorisation: x² − 5x + 6 = 0", question_math: ["x^2 - 5x + 6 = 0"], task: "solve_equation", lines: ["x^2 - 2x - 3x + 6 = 0", "x(x - 2) - 3(x - 2) = 0", "(x - 2)(x - 3) = 0", "x = -2, x = -3"] },
  subst: { question_text: "Solve by substitution: 2x + 3y = 13, x - y = 4", question_math: ["2x + 3y = 13", "x - y = 4"], task: "solve_equation", lines: ["From (2), x = 4 + y", "Substituting in (1): 2(4 + y) + 3y = 13", "8 + y + 3y = 13", "4y = 5", "y = 5/4", "x = 4 + 5/4 = 21/4"] },
  belal: { question_text: "", question_math: ["x^2 - 4x + 5x"], task: "simplify", lines: ["x^2 - 4x + 5x", "x^2 + 5x - x + 5x", "- x + 5x + x (x + 5)", "x(-1 + 5) + x(x + 5)", "x(-4) + x(x + 5)"] },
  kabir: { question_text: "Solve: x + y = 10 and x − y = 2", question_math: ["x + y = 10", "x - y = 2"], task: "solve_equation", lines: ["Adding both equations", "2x = 12", "x = 6", "6 + y = 10", "y = 16"] },
  ap: { question_text: "Find the sum of the first 10 terms of the AP 3, 7, 11, ...", question_math: [], task: "other", lines: ["a = 3, d = 4, n = 10", "S = n/2 (2a + nd)", "= 10/2 (6 + 40)", "= 5 × 46 = 230"] },
  t4: { question_text: "Simplify (sinθ + cosθ)²", question_math: ["(sinθ + cosθ)^2"], task: "simplify", lines: ["sin²θ + cos²θ", "= 1"] },
};
(async () => {
  const c = cases[process.argv[2] ?? "t1"], lang = (process.argv[3] ?? "en") as any;
  let t = Date.now();
  const s = await solve(c, lang);
  console.log("SOLVE", Date.now() - t, "ms", s.llm.provider, s.llm.model, "| sols", JSON.stringify(s.solutions), "| verified", JSON.stringify(s.verified));
  console.log("TRACE", s.trace.breakIndex, s.trace.breakKind, s.trace.verdicts.map((v) => v.status).join(","));
  console.log("STEPS", s.steps.map((x) => x.math).join(" | "));
  t = Date.now();
  const tu = await tutor(c, s, lang);
  console.log("TUTOR", Date.now() - t, "ms", tu.llm.provider, tu.llm.model, "failed attempts:", tu.llm.attempts.filter((a) => !a.ok).map((a) => `${a.model}: ${a.error}`));
  const { llm, ...rest } = tu;
  console.log(JSON.stringify(rest, null, 1));
  if (process.argv[4] === "lesson") {
    t = Date.now();
    const ls = await lesson(c, s, s.trace.breakIndex, tu.diagnosis, lang);
    console.log("LESSON", Date.now() - t, "ms", ls.llm.model, JSON.stringify({ intro: ls.intro, wrong: ls.wrong, steps: ls.steps, recap: ls.recap }, null, 1));
  }
})().catch((e) => { console.error("FAILED", e.message, JSON.stringify(e.attempts)); process.exit(1); });
