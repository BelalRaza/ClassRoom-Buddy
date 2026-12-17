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
  if (!input.question_text && !input.question_math.length) return jsonError("Please type the question.");
  try {
    return Response.json(await solve(input, b.lang === "hinglish" ? "hinglish" : "en"));
  } catch (e) {
    return jsonError((e as Error).message, 502, { attempts: (e as any).attempts });
  }
}
