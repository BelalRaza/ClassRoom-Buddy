import { lesson } from "@/lib/pipeline";
import { rateLimited, jsonError, cleanLines } from "@/lib/guard";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests, please wait a few minutes.", 429);
  const b = await req.json().catch(() => ({}));
  if (!b.solved?.steps) return jsonError("Missing solve result.");
  const input = { question_text: String(b.question_text ?? "").slice(0, 600), question_math: cleanLines(b.question_math, 4), task: b.task, lines: cleanLines(b.lines) };
  const wrongLine = Number.isInteger(b.wrongLine) ? b.wrongLine : null;
  try {
    return Response.json(await lesson(input, b.solved, wrongLine, String(b.diagnosis ?? "").slice(0, 600), b.lang === "hinglish" ? "hinglish" : "en"));
  } catch (e) {
    return jsonError((e as Error).message, 502, { attempts: (e as any).attempts });
  }
}
