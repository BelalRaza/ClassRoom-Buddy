"use client";
import katex from "katex";
import { useMemo } from "react";
import { toTex, isWordsLine } from "@/lib/mathcheck";

/** Renders a typed/transcribed line as maths when it parses, otherwise as plain text. */
export default function MathLine({ raw, className = "" }: { raw: string; className?: string }) {
  const html = useMemo(() => {
    if (!raw.trim() || isWordsLine(raw)) return null;
    const tex = toTex(raw);
    if (!tex) return null;
    const lead = /^\s*=/.test(raw) ? "= " : "";
    try {
      return katex.renderToString(lead + tex, { throwOnError: false, displayMode: false });
    } catch {
      return null;
    }
  }, [raw]);
  if (!html) return <span className={`mathline words ${className}`}>{raw}</span>;
  return <span className={`mathline ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
