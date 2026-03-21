import { CardOutputSchema, type CardOutput, type AnkiConnectNote } from "./types";

interface ParseResult {
  cards: CardOutput[];
  dropped: number;
  parseError?: string;
}

export function parseCardsFromLLM(raw: string): ParseResult {
  let jsonStr = raw;
  const codeBlockMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (codeBlockMatch) {
    jsonStr = codeBlockMatch[1].trim();
  }

  const arrayMatch = jsonStr.match(/\[[\s\S]*\]/);
  if (arrayMatch) {
    jsonStr = arrayMatch[0];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { cards: [], dropped: 0, parseError: "JSON parse failed" };
  }

  if (!Array.isArray(parsed)) {
    return { cards: [], dropped: 0, parseError: "Response is not an array" };
  }

  const cards: CardOutput[] = [];
  let dropped = 0;

  for (const item of parsed) {
    const result = CardOutputSchema.safeParse(item);
    if (result.success) {
      cards.push(result.data);
    } else {
      dropped++;
    }
  }

  return { cards, dropped };
}

export function toAnkiNotes(
  cards: CardOutput[],
  deckName: string,
  basicModelName: string,
  clozeModelName: string,
  sourceBasename: string
): AnkiConnectNote[] {
  return cards.map((card) => {
    const autoTags = ["ankigen", `source::${sourceBasename}`];
    const allTags = [...autoTags, ...(card.tags || [])];

    if (card.type === "basic") {
      return {
        deckName,
        modelName: basicModelName,
        fields: {
          Question: card.front,
          Hint: card.hint || "",
          Answer: card.back,
          Explanation: card.explanation || "",
          Context: card.context || "",
          Source: sourceBasename,
          Difficulty: card.difficulty || "intermediate",
        },
        options: { allowDuplicate: false, duplicateScope: "deck" },
        tags: allTags,
      };
    } else {
      return {
        deckName,
        modelName: clozeModelName,
        fields: {
          Text: card.text,
          Hint: card.hint || "",
          Extra: card.extra || "",
          Explanation: card.explanation || "",
          Context: card.context || "",
          Source: sourceBasename,
          Difficulty: card.difficulty || "intermediate",
        },
        options: { allowDuplicate: false, duplicateScope: "deck" },
        tags: allTags,
      };
    }
  });
}
