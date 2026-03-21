import type { NoteInput, Strategy } from "./types";

const KOREAN_RANGE = /[\u3131-\uD79D]/g;

export function estimateTokens(text: string): number {
  const koreanChars = (text.match(KOREAN_RANGE) || []).length;
  const otherChars = text.length - koreanChars;
  return Math.ceil(koreanChars / 1.5 + otherChars / 4);
}

export function decideStrategy(
  notes: NoteInput[],
  maxContextTokens: number
): Strategy {
  if (notes.length <= 1) return "batch";

  const totalTokens = notes.reduce(
    (sum, note) => sum + estimateTokens(note.content),
    0
  );

  return totalTokens <= maxContextTokens ? "batch" : "individual";
}
