import { transcribe } from "@/lib/pipeline";
import { rateLimited, jsonError } from "@/lib/guard";

export const maxDuration = 120;

const MAX_PAGES = 4;

export async function POST(req: Request) {
  if (rateLimited(req)) return jsonError("Too many requests, please wait a few minutes.", 429);
  const b = await req.json().catch(() => ({}));
  // `images` (pages in order) or the older single `image`.
  const raw: unknown[] = Array.isArray(b.images) ? b.images : b.image ? [b.image] : [];
  if (!raw.length) return jsonError("Send at least one photo.");
  if (raw.length > MAX_PAGES) return jsonError(`Up to ${MAX_PAGES} photos at a time, please.`);
  const images: { mime: string; base64: string }[] = [];
  for (const img of raw) {
    const m = typeof img === "string" ? img.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/) : null;
    if (!m) return jsonError("Send photos as JPEG, PNG or WebP data URLs.");
    if (m[2].length > 5_000_000) return jsonError("A photo is too large; please retake it closer.");
    images.push({ mime: m[1], base64: m[2] });
  }
  try {
    return Response.json(await transcribe(images, b.continuation === true));
  } catch (e) {
    return jsonError((e as Error).message, 502, { attempts: (e as any).attempts });
  }
}
