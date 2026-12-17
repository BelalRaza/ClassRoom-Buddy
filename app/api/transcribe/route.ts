import { transcribe } from "@/lib/pipeline";
import { rateLimited, jsonError } from "@/lib/guard";

export const maxDuration = 120;

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests, please wait a few minutes.", 429);
  const { image } = await req.json().catch(() => ({}));
  const m = typeof image === "string" ? image.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/) : null;
  if (!m) return jsonError("Send the photo as a JPEG, PNG or WebP data URL.");
  if (m[2].length > 5_000_000) return jsonError("Photo too large; please retake it closer.");
  try {
    return Response.json(await transcribe({ mime: m[1], base64: m[2] }));
  } catch (e) {
    return jsonError((e as Error).message, 502, { attempts: (e as any).attempts });
  }
}
