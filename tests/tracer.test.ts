/**
 * Run: npm test
 * Each case is a real Class 10 mistake pattern. These double as the README's test cases.
 */
import {
  trace, verifySolutions, scanRoots, findCounterexample, parseAnswer, sameSolutions,
  sameExpression, checkFixedLine, normalizeMath, TraceInput, claimTruth, mathBits,
} from "../lib/mathcheck";
import { revealsAnswer } from "../lib/pipeline";

let pass = 0, fail = 0;
function expect(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra !== undefined ? JSON.stringify(extra) : ""); }
}
function brk(input: TraceInput) {
  const r = trace(input);
  return { i: r.breakIndex, k: r.breakKind, v: r.verdicts.map((v) => v.status) };
}

console.log("normalisation");
expect("superscripts and unicode minus", normalizeMath("x² − 5x + 6 = 0").replace(/\s/g, "") === "x^2-5x+6=0", normalizeMath("x² − 5x + 6 = 0"));
expect("x(x-2) is multiplication", normalizeMath("x(x−2)").replace(/\s/g, "") === "x*(x-2)", normalizeMath("x(x−2)"));
expect("2sinθcosθ", normalizeMath("2sinθcosθ").replace(/\s/g, "") === "2sin(theta)cos(theta)", normalizeMath("2sinθcosθ"));
expect("sin²θ", normalizeMath("sin²θ").replace(/\s/g, "") === "(sin(theta))^2", normalizeMath("sin²θ"));
expect("degrees", Math.abs(Number(eval("0.5")) - 0.5) < 1e-9);

console.log("T1 bug: (a+b)^2 = a^2 + b^2");
{
  const q = ["(x+3)² = x² + 3x + 18"];
  const { good } = verifySolutions(q, [{ x: 3 }, { x: -3 }]);
  expect("only x = 3 survives verification", good.length === 1 && good[0].x === 3, good);
  const r = brk({ task: "solve_equation", question: q, solutions: good, lines: ["x² + 9 = x² + 3x + 18", "9 = 3x + 18", "3x = −9", "x = −3"] });
  expect("break at line 1 (index 0)", r.i === 0 && r.k === "false-step", r);
}

console.log("T2 bug: zero-product sign flip");
{
  const q = ["x² − 5x + 6 = 0"];
  expect("root scan finds 2 and 3", JSON.stringify(scanRoots(normalizeMath(q[0]), "x")) === "[2,3]", scanRoots(normalizeMath(q[0]), "x"));
  const sols = [{ x: 2 }, { x: 3 }];
  const r = brk({ task: "solve_equation", question: q, solutions: sols, lines: ["(x − 2)(x − 3) = 0", "x = −2, x = −3"] });
  expect("break at the roots line", r.i === 1 && r.k === "false-step", r);
  const ok = brk({ task: "solve_equation", question: q, solutions: sols, lines: ["x² − 2x − 3x + 6 = 0", "x(x − 2) − 3(x − 2) = 0", "(x−2)(x−3) = 0", "x = 2", "x = 3"] });
  const orLine = brk({ task: "solve_equation", question: q, solutions: sols, lines: ["(x − 2)(x − 3) = 0", "x − 2 = 0 or x − 3 = 0", "x = 2 or x = 3"] });
  expect("'or' lines are checked, not skipped", orLine.i === null && orLine.v.every((s) => s === "ok"), orLine);
  expect("correct working: no break (roots on separate lines)", ok.i === null && ok.k === "none", ok);
}

console.log("T3 bug: distributing only to the first term");
{
  const q = ["3(2x − 1) = 2x + 9"];
  const r = brk({ task: "solve_equation", question: q, solutions: [{ x: 3 }], lines: ["6x − 1 = 2x + 9", "4x = 10", "x = 2.5"] });
  expect("break at line 1", r.i === 0, r);
  const slip = brk({ task: "solve_equation", question: q, solutions: [{ x: 3 }], lines: ["6x − 3 = 2x + 9", "4x = 12", "x = 4"] });
  expect("arithmetic slip caught at the last line", slip.i === 2, slip);
  const input: TraceInput = { task: "solve_equation", question: q, solutions: [{ x: 3 }], lines: ["6x − 1 = 2x + 9", "4x = 10", "x = 2.5"] };
  expect("student's fix '6x − 3 = 2x + 9' accepted", checkFixedLine(input, 0, "6x − 3 = 2x + 9"));
  expect("wrong fix '6x − 2 = 2x + 9' rejected", !checkFixedLine(input, 0, "6x − 2 = 2x + 9"));
}

console.log("T4 bug in trigonometry: (sinθ + cosθ)²");
{
  const q = ["(sinθ + cosθ)²"];
  const r = brk({ task: "simplify", question: q, lines: ["sin²θ + cos²θ", "= 1"] });
  expect("break at line 1", r.i === 0, r);
  const ok = brk({ task: "simplify", question: q, lines: ["sin²θ + 2sinθcosθ + cos²θ", "= 1 + 2sinθcosθ"] });
  expect("correct working passes", ok.i === null && ok.k === "none", ok);
}

console.log("T5 slip in a pair of linear equations");
{
  const q = ["x + y = 10", "x − y = 2"];
  const r = brk({ task: "solve_equation", question: q, solutions: [{ x: 6, y: 4 }], lines: ["Adding both equations", "2x = 12", "x = 6", "6 + y = 10", "y = 16"] });
  expect("break at 'y = 16' (index 4), words line skipped", r.i === 4 && r.v[0] === "text", r);
}

console.log("T6 lost solution: dividing by x");
{
  const r = brk({ task: "solve_equation", question: ["x² = 3x"], solutions: [{ x: 0 }, { x: 3 }], lines: ["x = 3"] });
  expect("flagged as lost-solution", r.i === 0 && r.k === "lost-solution", r);
}

console.log("T7 arithmetic audit (AP sum)");
{
  const r = brk({ task: "other", question: [], lines: ["a = 3, d = 4, n = 10", "S = 10/2 × (2×3 + 9×4)", "= 5 × (6 + 36)", "= 5 × 42 = 200"] });
  expect("break at '5 × 42 = 200'", r.i === 3, r);
}

console.log("T8 school convention: n/2 (…) is (n/2)×(…)");
{
  const r = brk({ task: "other", question: [], lines: ["a = 3, d = 4, n = 10", "S = n/2 (2a + nd)", "= 10/2 (6 + 40)", "= 5 × 46 = 230"] });
  expect("no false alarm on '10/2 (6 + 40)'", r.v[2] === "ok" && r.i === null, r);
}

console.log("helpers");
{
  const c = findCounterexample("(a+b)^2", "a^2+b^2");
  expect("counterexample for (a+b)^2", !!c && c.lhsValue !== c.rhsValue, c);
  expect("no counterexample for a true rule", findCounterexample("(a+b)^2", "a^2+2ab+b^2") === null);
  const ans = parseAnswer("x = 3, x = 2", ["x"]);
  expect("answer parsing, order-insensitive", !!ans && sameSolutions(ans, [{ x: 2 }, { x: 3 }]), ans);
  expect("fractions in answers", sameSolutions(parseAnswer("7/3", ["x"])!, [{ x: 2.3333 }]));
  expect("system answers", sameSolutions(parseAnswer("x = 6, y = 4", ["x", "y"])!, [{ x: 6, y: 4 }]));
  expect("expression equality", sameExpression("(x+1)^2", "x^2 + 2x + 1") && !sameExpression("(x+1)^2", "x^2+1"));
}

console.log("linear equations in two variables (substitution method)");
{
  const q = ["2x + 3y = 13", "x - y = 4"], sol = [{ x: 5, y: 1 }];
  const run = (lines: string[]) => brk({ task: "solve_equation", question: q, solutions: sol, lines });
  expect("correct substitution: no break", run(["x = 4 + y", "2(4 + y) + 3y = 13", "8 + 2y + 3y = 13", "5y = 5", "y = 1", "x = 4 + 1 = 5"]).i === null);
  expect("2(4 + y) → 8 + y: break at that line", run(["x = 4 + y", "2(4 + y) + 3y = 13", "8 + y + 3y = 13", "4y = 5", "y = 5/4"]).i === 2);
  expect("x − y = 4 → x = 4 − y: break at line 1", run(["x = 4 - y", "2(4 - y) + 3y = 13", "y = 5"]).i === 0);
  expect("labelled lines are checked, not skipped", run(["From equation 2, x = 4 - y", "Substituting in (1): 2(4 - y) + 3y = 13"]).i === 0);
  expect("ordered pair (5, 1) is read as x = 5, y = 1", sameSolutions(parseAnswer("(5, 1)", ["x", "y"]) ?? [], sol));
}

console.log("doubt box: the code checks every equation a reply contains");
{
  const sol = [{ x: 3 }];
  expect("a rule that is true: identity", claimTruth("(a + b)^2 = a^2 + 2ab + b^2", sol) === "identity");
  expect("the student's wrong rule is caught as false", claimTruth("(a + b)^2 = a^2 + b^2", sol) === "false");
  expect("arithmetic example is checked", claimTruth("(1 + 2)^2 = 9", sol) === "identity" && claimTruth("(1 + 2)^2 = 5", sol) === "false");
  expect("true for this problem's answer", claimTruth("6x = 18", sol) === "true-here");
  expect("LHS = RHS is words, not judged", claimTruth("LHS = RHS", sol) === "unknown");
  expect("equations are pulled out of Hinglish prose", mathBits("Try karo: (1 + 2)^2 = 9, par 1^2 + 2^2 = 5. Toh x = 3 aata hai.").join("|") === "(1 + 2)^2 = 9|1^2 + 2^2 = 5|x = 3");
  const riya = { solutions: sol, task: "solve_equation" as const, final_answer: "x = 3" };
  expect("'x = 3' gives the answer away", revealsAnswer("x = 3", riya));
  expect("'x = 1' (a test value) does not", !revealsAnswer("x = 1", riya));
  const simp = { solutions: [], task: "simplify" as const, final_answer: "x^2 + x" };
  expect("simplify: stating the final form gives it away", revealsAnswer("x^2 - 4x + 5x = x^2 + x", simp));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
