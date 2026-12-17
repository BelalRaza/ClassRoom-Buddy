import { geminiKeys, keysFor, markLimited, markOk } from "./keys";
/**
 * Free-tier LLM fallback chain: several Gemini models, then Groq, then OpenRouter.
 *
 * Free tiers fail in three ways: 429 (rate limited), 503 (overloaded) and
 * very slow responses. Each attempt gets a hard timeout, and a response only
 * counts if it parses as JSON AND passes the caller's validator (for example,
 * "the proposed answer really satisfies the equation"). Otherwise we move on.
 * Keys are read from server-side environment variables and never reach the browser.
 */

export type Attempt = { provider: string; model: string; ok: boolean; ms: number; error?: string };
export type LLMRequest<T> = {
  label: string;
  system: string;
  user: string;
  /** Photos, in order (e.g. page 1, page 2). */
  images?: { mime: string; base64: string }[];
  /** Return an error string to reject the answer and try the next model. */
  validate?: (data: T) => string | null;
  maxOutputTokens?: number;
};
export type LLMResult<T> = { data: T; provider: string; model: string; attempts: Attempt[] };

type Provider = { name: "gemini" | "groq" | "openrouter"; model: string; key: string };

function list(env: string | undefined, fallback: string): string[] {
  return (env?.trim() ? env : fallback).split(",").map((s) => s.trim()).filter(Boolean);
}

function providers(): Provider[] {
  const out: Provider[] = [];
  const g = geminiKeys().length ? "pool" : "", q = process.env.GROQ_API_KEY, o = process.env.OPENROUTER_API_KEY;
  // Fast model first: the code checker rejects wrong answers, so a cheap model is safe to try first
  // and a stronger one only runs when the cheap one fails a check.
  if (g) for (const m of list(process.env.GEMINI_MODELS, "gemini-3.1-flash-lite,gemini-3-flash-preview,gemini-flash-lite-latest")) out.push({ name: "gemini", model: m, key: g });
  if (q) for (const m of list(process.env.GROQ_MODELS, "qwen/qwen3.8-27b")) out.push({ name: "groq", model: m, key: q });
  if (o) for (const m of list(process.env.OPENROUTER_MODELS, "nvidia/nemotron-3.5-super-vl:free,google/gemma-4-31b-it:free")) {
    // Only ever call free models, so a misconfigured env var can never spend money.
    if (m.endsWith(":free")) out.push({ name: "openrouter", model: m, key: o });
  }
  return out;
}

export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error("no JSON object in response");
}

async function callGemini(p: Provider, req: LLMRequest<unknown>, signal: AbortSignal): Promise<string> {
  const parts: unknown[] = [{ text: req.user }];
  for (const img of req.images ?? []) parts.push({ inline_data: { mime_type: img.mime, data: img.base64 } });
  const send = (key: string, thinking: boolean) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent`, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
          maxOutputTokens: 8192,
          // Unbounded thinking burned ~7,900 tokens on a one-line equation and truncated the JSON.
          ...(thinking ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
        },
      }),
    });
  // Key pool: a 429 (this project's quota is used up) comes back fast, so try the next key at once.
  const pool = keysFor(p.model);
  if (!pool.length) throw new Error("429 every key's quota for this model is used up (cooling off)");
  let res: Response | null = null, body: any = {};
  for (const { key, i } of pool) {
    res = await send(key, true);
    if (res.status === 400) res = await send(key, false); // model without thinking controls
    body = await res.json().catch(() => ({}));
    if (res.status !== 429) { if (res.ok) markOk(i, p.model); break; }
    markLimited(i, p.model, body);
    console.warn(`[keys] ${p.model}: key #${i + 1} hit its quota, moving to the next key`);
  }
  if (!res!.ok) throw new Error(`${res!.status} ${body?.error?.message ?? ""}`.slice(0, 160));
  const out = (body?.candidates?.[0]?.content?.parts ?? []).filter((x: any) => !x.thought && x.text).map((x: any) => x.text).join("");
  if (!out) throw new Error(`empty response (${body?.candidates?.[0]?.finishReason ?? "no candidate"})`);
  return out;
}

async function callOpenAIStyle(p: Provider, req: LLMRequest<unknown>, signal: AbortSignal): Promise<string> {
  const url = p.name === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
  const content: unknown[] = [{ type: "text", text: req.user }];
  for (const img of req.images ?? []) content.push({ type: "image_url", image_url: { url: `data:${img.mime};base64,${img.base64}` } });
  const body: Record<string, unknown> = {
    model: p.model,
    temperature: 0.2,
    messages: [{ role: "system", content: req.system }, { role: "user", content: req.images?.length ? content : req.user }],
  };
  if (p.name === "groq") {
    // Groq's free tier allows ~1000 output tokens per minute, so keep replies short and skip visible reasoning.
    body.max_tokens = Math.min(req.maxOutputTokens ?? 1000, 1000);
    body.response_format = { type: "json_object" };
    body.reasoning_format = "hidden";
  } else {
    body.max_tokens = req.maxOutputTokens ?? 4000;
  }
  const res = await fetch(url, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", authorization: `Bearer ${p.key}`, "x-title": "ClassRoom Buddy" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.error) throw new Error(`${res.status} ${json?.error?.message ?? ""}`.slice(0, 160));
  const out = json?.choices?.[0]?.message?.content;
  if (!out) throw new Error("empty response");
  return out;
}

export async function askJson<T>(req: LLMRequest<T>): Promise<LLMResult<T>> {
  const chain = providers();
  if (!chain.length) throw new Error("No API keys configured. Set GEMINI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY.");
  const perAttempt = Number(process.env.LLM_TIMEOUT_MS ?? 20000);
  const deadline = Date.now() + Number(process.env.LLM_TOTAL_BUDGET_MS ?? 50000);
  const attempts: Attempt[] = [];
  for (const p of chain) {
    const left = deadline - Date.now();
    if (left < 3000) break;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(perAttempt, left));
    const t0 = Date.now();
    try {
      const text = p.name === "gemini" ? await callGemini(p, req as LLMRequest<unknown>, ctrl.signal) : await callOpenAIStyle(p, req as LLMRequest<unknown>, ctrl.signal);
      const data = extractJson(text) as T;
      const problem = req.validate?.(data);
      if (problem) throw new Error(`rejected by checker: ${problem}`);
      attempts.push({ provider: p.name, model: p.model, ok: true, ms: Date.now() - t0 });
      console.log(`[llm] ${req.label} ok via ${p.name}/${p.model} in ${Date.now() - t0}ms`);
      return { data, provider: p.name, model: p.model, attempts };
    } catch (e) {
      const msg = ctrl.signal.aborted ? "timed out" : (e as Error).message;
      attempts.push({ provider: p.name, model: p.model, ok: false, ms: Date.now() - t0, error: msg });
      console.warn(`[llm] ${req.label} failed via ${p.name}/${p.model}: ${msg}`);
    } finally {
      clearTimeout(timer);
    }
  }
  const err = new Error("All AI providers failed or timed out.") as Error & { attempts?: Attempt[] };
  err.attempts = attempts;
  throw err;
}
