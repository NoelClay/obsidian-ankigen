import { describe, it, expect } from "vitest";
import { estimateTokens, decideStrategy } from "../token-estimator";
import type { NoteInput } from "../types";

describe("estimateTokens", () => {
  it("estimates Korean text at ~1.5 chars per token", () => {
    const tokens = estimateTokens("가나다라마바사아자차카타파하");
    expect(tokens).toBeGreaterThanOrEqual(9);
    expect(tokens).toBeLessThanOrEqual(10);
  });

  it("estimates English text at ~4 chars per token", () => {
    const tokens = estimateTokens("Hello world, this is a test sentence.");
    expect(tokens).toBeGreaterThanOrEqual(8);
    expect(tokens).toBeLessThanOrEqual(10);
  });

  it("handles mixed Korean and English", () => {
    const tokens = estimateTokens("Hello 세계");
    expect(tokens).toBeGreaterThan(0);
  });

  it("returns 0 for empty string", () => {
    expect(estimateTokens("")).toBe(0);
  });
});

describe("decideStrategy", () => {
  const makeNotes = (count: number, charsEach: number): NoteInput[] =>
    Array.from({ length: count }, (_, i) => ({
      path: `note${i}.md`,
      content: "가".repeat(charsEach),
      basename: `note${i}`,
    }));

  it("returns batch when total tokens under limit", () => {
    const notes = makeNotes(3, 1500);
    expect(decideStrategy(notes, 100000)).toBe("batch");
  });

  it("returns individual when total tokens exceed limit", () => {
    const notes = makeNotes(200, 1500);
    expect(decideStrategy(notes, 100000)).toBe("individual");
  });

  it("returns batch for single note regardless of size", () => {
    const notes = makeNotes(1, 150000);
    expect(decideStrategy(notes, 100000)).toBe("batch");
  });
});
