import { describe, it, expect } from "vitest";
import { parseCardsFromLLM, toAnkiNotes } from "../card-parser";

describe("parseCardsFromLLM", () => {
  it("parses valid JSON array", () => {
    const raw = '[{"type":"basic","front":"Q?","back":"A","tags":["os"]}]';
    const result = parseCardsFromLLM(raw);
    expect(result.cards).toHaveLength(1);
    expect(result.dropped).toBe(0);
  });

  it("extracts JSON from markdown code block", () => {
    const raw = 'Here are the cards:\n```json\n[{"type":"basic","front":"Q","back":"A"}]\n```';
    const result = parseCardsFromLLM(raw);
    expect(result.cards).toHaveLength(1);
  });

  it("drops invalid cards and reports count", () => {
    const raw = '[{"type":"basic","front":"Q","back":"A"},{"type":"basic","front":"","back":"A"}]';
    const result = parseCardsFromLLM(raw);
    expect(result.cards).toHaveLength(1);
    expect(result.dropped).toBe(1);
  });

  it("returns empty on completely unparseable input", () => {
    const result = parseCardsFromLLM("not json at all");
    expect(result.cards).toHaveLength(0);
    expect(result.parseError).toBeTruthy();
  });

  it("drops cloze cards without cloze syntax", () => {
    const raw = '[{"type":"cloze","text":"no cloze here","extra":""}]';
    const result = parseCardsFromLLM(raw);
    expect(result.cards).toHaveLength(0);
    expect(result.dropped).toBe(1);
  });

  it("accepts cloze cards with valid syntax", () => {
    const raw = '[{"type":"cloze","text":"test {{c1::answer}}","extra":""}]';
    const result = parseCardsFromLLM(raw);
    expect(result.cards).toHaveLength(1);
  });

  it("returns empty array when all cards are invalid", () => {
    const raw = '[{"type":"basic","front":"","back":""},{"type":"unknown"}]';
    const result = parseCardsFromLLM(raw);
    expect(result.cards).toHaveLength(0);
    expect(result.dropped).toBe(2);
  });
});

describe("toAnkiNotes", () => {
  it("converts basic card to AnkiConnectNote with Socratic fields", () => {
    const cards = [{
      type: "basic" as const, front: "Q?", back: "A",
      hint: "Think about...", explanation: "Because...", context: "Relates to OS",
      difficulty: "intermediate" as const, tags: ["os"]
    }];
    const notes = toAnkiNotes(cards, "CS::OS", "AnkiGen-Socratic", "AnkiGen-Cloze", "ch05");
    expect(notes[0].deckName).toBe("CS::OS");
    expect(notes[0].modelName).toBe("AnkiGen-Socratic");
    expect(notes[0].fields.Question).toBe("Q?");
    expect(notes[0].fields.Hint).toBe("Think about...");
    expect(notes[0].fields.Answer).toBe("A");
    expect(notes[0].fields.Explanation).toBe("Because...");
    expect(notes[0].fields.Context).toBe("Relates to OS");
    expect(notes[0].fields.Difficulty).toBe("intermediate");
    expect(notes[0].fields.Source).toBe("ch05");
    expect(notes[0].tags).toContain("ankigen");
    expect(notes[0].tags).toContain("source::ch05");
    expect(notes[0].tags).toContain("os");
  });

  it("converts cloze card to AnkiConnectNote with extended fields", () => {
    const cards = [{
      type: "cloze" as const, text: "{{c1::test}}", extra: "info",
      hint: "Remember...", explanation: "Why", context: "Links to",
      difficulty: "basic" as const, tags: []
    }];
    const notes = toAnkiNotes(cards, "Deck", "AnkiGen-Socratic", "AnkiGen-Cloze", "note1");
    expect(notes[0].modelName).toBe("AnkiGen-Cloze");
    expect(notes[0].fields.Text).toBe("{{c1::test}}");
    expect(notes[0].fields.Hint).toBe("Remember...");
    expect(notes[0].fields.Explanation).toBe("Why");
  });
});
