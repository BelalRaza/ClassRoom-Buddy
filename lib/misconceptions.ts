/**
 * A hand-written library of common Class 10 (CBSE/NCERT) maths misconceptions.
 *
 * This replaces RAG for v1: the syllabus is small and well known, so a curated
 * list injected into the prompt is more reliable than a vector search over
 * documents. The model must pick one of these ids (or "other"), which keeps
 * diagnoses consistent and lets us count repeat mistakes per student.
 */
export const MISCONCEPTIONS = [
  { id: "square-of-sum", name: "Squaring a bracket term by term", rule: "(a+b)^2 = a^2 + b^2", kind: "bug" },
  { id: "partial-distribution", name: "Multiplying only the first term in a bracket", rule: "a(b - c) = ab - c", kind: "bug" },
  { id: "transpose-sign", name: "Moving a term across = without changing its sign", rule: "x + 5 = 9 → x = 9 + 5", kind: "bug" },
  { id: "zero-product-sign", name: "Wrong sign when reading roots from factors", rule: "(x - 2)(x - 3) = 0 → x = -2, -3", kind: "bug" },
  { id: "divide-by-variable", name: "Dividing both sides by the variable (loses x = 0)", rule: "x^2 = 3x → x = 3", kind: "bug" },
  { id: "square-root-one-sign", name: "Taking only the positive square root", rule: "x^2 = 9 → x = 3", kind: "bug" },
  { id: "fraction-add", name: "Adding fractions top-and-bottom", rule: "a/b + c/d = (a+c)/(b+d)", kind: "bug" },
  { id: "negative-square", name: "Squaring a negative number", rule: "(-3)^2 = -9", kind: "bug" },
  { id: "quadratic-formula", name: "Misusing the quadratic formula (sign of -b, or 2a only under the root)", rule: "x = -b ± sqrt(b^2-4ac) / 2a", kind: "bug" },
  { id: "discriminant-sign", name: "Sign slip in b^2 - 4ac when c is negative", rule: "b^2 - 4a(-c) = b^2 - 4ac", kind: "bug" },
  { id: "ap-nth-term", name: "nth term of an AP as a + nd", rule: "a_n = a + nd", kind: "bug" },
  { id: "ap-sum", name: "Misusing the AP sum formula", rule: "S_n = n(2a + (n-1)d)", kind: "bug" },
  { id: "trig-square-sum", name: "Treating (sinθ + cosθ)^2 as sin^2θ + cos^2θ", rule: "(sinθ + cosθ)^2 = 1", kind: "bug" },
  { id: "trig-ratio-swap", name: "Mixing up reciprocal trig ratios", rule: "secθ = 1/sinθ", kind: "gap" },
  { id: "root-of-sum", name: "Square root of a sum split up", rule: "sqrt(a^2 + b^2) = a + b", kind: "bug" },
  { id: "cancel-across-plus", name: "Cancelling terms across a + sign", rule: "(x + 2)/x = 2", kind: "bug" },
  { id: "substitution-slip", name: "Substituting back into the wrong equation or with a sign slip", rule: "x = 6 into x + y = 10 → y = 16", kind: "slip" },
  { id: "arithmetic-slip", name: "Calculation slip", rule: "12 ÷ 4 = 4", kind: "slip" },
  { id: "word-problem-setup", name: "Translating the words into the wrong equation", rule: "'5 more than x' → 5x", kind: "gap" },
] as const;

export type MisconceptionId = (typeof MISCONCEPTIONS)[number]["id"] | "other";

export function misconceptionList(): string {
  return MISCONCEPTIONS.map((m) => `- ${m.id}: ${m.name} (e.g. ${m.rule}) [${m.kind}]`).join("\n");
}
