import { solve } from "@/lib/pipeline";
import { rateLimited, jsonError, cleanLines } from "@/lib/guard";

export const maxDuration = 120;

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests, please wait a few minutes.", 429);
  const b = await req.json().catch(() => ({}));
  const input = {
    question_text: String(b.question_text ?? "").slice(0, 600),
    question_math: cleanLines(b.question_math, 4),
    task: b.task,
    lines: cleanLines(b.lines),
  };
  if (!input.question_text && !input.question_math.length) {
    if (!input.lines.length) return jsonError("Please type the question or at least one line of working.");
    // No question visible: treat line 1 as the starting point (same rule as the browser).
    const first = input.lines[0].replace(/^\s*=\s*/, "");
    input.question_math = [first];
    input.task = first.includes("=") ? "solve_equation" : "simplify";
  }
  try {
    return Response.json(await solve(input, b.lang === "hinglish" ? "hinglish" : "en"));
  } catch (e) {
    return jsonError((e as Error).message, 502, { attempts: (e as any).attempts });
  }
}
