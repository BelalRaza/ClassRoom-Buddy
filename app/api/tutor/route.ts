import { tutor } from "@/lib/pipeline";
import { rateLimited, jsonError, cleanLines } from "@/lib/guard";

export const maxDuration = 120;

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests, please wait a few minutes.", 429);
  const b = await req.json().catch(() => ({}));
  if (!b.solved?.trace) return jsonError("Missing solve result.");
  const input = {
    question_text: String(b.question_text ?? "").slice(0, 600),
    question_math: cleanLines(b.question_math, 4),
    task: b.task,
    lines: cleanLines(b.lines),
  };
  try {
    return Response.json(await tutor(input, b.solved, b.lang === "hinglish" ? "hinglish" : "en"));
  } catch (e) {
    return jsonError((e as Error).message, 502, { attempts: (e as any).attempts });
  }
}
