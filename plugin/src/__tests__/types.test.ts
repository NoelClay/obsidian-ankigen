import { describe, it, expect } from "vitest";
import { ConceptMapSchema, CardArraySchema, CardOutputSchema } from "../types";

describe("ConceptMapSchema", () => {
  it("validates a valid concept map", () => {
    const valid = {
      title: "CPU 성능 향상",
      concepts: [
        { name: "클럭 신호", type: "definition", keywords: ["펄스", "동기화"] },
        { name: "멀티코어", type: "relationship", keywords: ["코어"], relatedTo: ["클럭 신호"] },
      ],
      feynmanQuestions: ["왜 클럭 속도를 무한정 올릴 수 없는가?"],
      hasCode: false,
      hasFormulas: false,
    };
    expect(ConceptMapSchema.parse(valid)).toEqual(valid);
  });

  it("rejects missing title", () => {
    expect(() => ConceptMapSchema.parse({ concepts: [] })).toThrow();
  });

  it("rejects invalid concept type", () => {
    expect(() => ConceptMapSchema.parse({
      title: "test",
      concepts: [{ name: "x", type: "invalid", keywords: [] }],
      feynmanQuestions: [],
      hasCode: false,
      hasFormulas: false,
    })).toThrow();
  });
});

describe("CardOutputSchema", () => {
  it("validates basic card", () => {
    const card = { type: "basic", front: "Q?", back: "A" };
    const result = CardOutputSchema.parse(card);
    expect(result.type).toBe("basic");
  });

  it("validates cloze card with valid cloze syntax", () => {
    const card = { type: "cloze", text: "클럭은 {{c1::펄스}}이다" };
    const result = CardOutputSchema.parse(card);
    expect(result.type).toBe("cloze");
  });

  it("rejects cloze card without cloze deletion", () => {
    expect(() => CardOutputSchema.parse({ type: "cloze", text: "no cloze here" })).toThrow();
  });

  it("rejects card with empty front", () => {
    expect(() => CardOutputSchema.parse({ type: "basic", front: "", back: "A" })).toThrow();
  });

  it("rejects unknown card type", () => {
    expect(() => CardOutputSchema.parse({ type: "unknown", front: "Q", back: "A" })).toThrow();
  });
});

describe("CardArraySchema", () => {
  it("validates mixed basic and cloze cards", () => {
    const cards = [
      { type: "basic", front: "Q?", back: "A", tags: ["os"] },
      { type: "cloze", text: "클럭은 {{c1::펄스}}이다", extra: "", tags: [] },
    ];
    expect(CardArraySchema.parse(cards)).toHaveLength(2);
  });
});
