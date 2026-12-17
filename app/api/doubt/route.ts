import { doubt } from "@/lib/pipeline";
import { rateLimited, jsonError, cleanLines } from "@/lib/guard";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests, please wait a few minutes.", 429);
  const b = await req.json().catch(() => ({}));
  const question = String(b.question ?? "").trim().slice(0, 400);
  if (!question) return jsonError("Type your doubt first.");
  if (!b.solved?.steps || !b.solved?.trace) return jsonError("Missing solve result.");
  const input = { question_text: String(b.question_text ?? "").slice(0, 600), question_math: cleanLines(b.question_math, 4), task: b.task, lines: cleanLines(b.lines) };
  const history = (Array.isArray(b.history) ? b.history : []).slice(-4).map((h: any) => ({ q: String(h?.q ?? "").slice(0, 400), a: String(h?.a ?? "").slice(0, 900) }));
  const ctx = {
    diagnosis: String(b.diagnosis ?? "").slice(0, 600),
    title: String(b.title ?? "").slice(0, 120),
    hints: (Array.isArray(b.hints) ? b.hints : []).slice(0, 6).map((h: unknown) => String(h).slice(0, 300)),
    unlocked: b.unlocked === true,
  };
  try {
    return Response.json(await doubt(input, b.solved, ctx, history, question, b.lang === "hinglish" ? "hinglish" : "en"));
  } catch (e) {
    return jsonError((e as Error).message, 502, { attempts: (e as any).attempts });
  }
}
