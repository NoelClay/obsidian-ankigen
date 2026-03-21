import type { ChatMessage, NoteInput } from "./types";

const ANALYSIS_SYSTEM_PROMPT = `You are a study note analyzer. Analyze the markdown note structure and extract a concept map.

Instructions:
- Extract key concepts from heading hierarchy (#, ##, ###)
- Identify question-form headings (Feynman technique pattern)
- Identify relationships between concepts: definition, relationship, causal, procedure
- Check for code blocks, formulas, diagrams
- Output language must match the note language

Output ONLY a valid JSON object with this schema:
{
  "title": "note title or topic",
  "concepts": [
    {"name": "concept name", "type": "definition|relationship|causal|procedure", "keywords": ["k1","k2"], "relatedTo": ["other concept"]}
  ],
  "feynmanQuestions": ["questions extracted from headings"],
  "hasCode": false,
  "hasFormulas": false
}`;

const GENERATION_SYSTEM_PROMPT = `You are a high-quality Anki flashcard generator. Given a concept map, generate flashcards.

Rules:
1. Minimum information principle — one fact per card
2. Active recall — prefer "What is the difference between X and Y?" over "What is X?"
3. Card type selection:
   - definition/fact -> cloze (e.g., "X is {{c1::definition}}")
   - relationship/comparison/causal -> basic (Front: question, Back: answer)
   - procedure/sequence -> cloze with ordered blanks
4. If feynmanQuestions exist, use them directly as Front for basic cards
5. Generate cards in the same language as the source content

Output ONLY a valid JSON array:
[{"type":"basic","front":"...","back":"...","tags":["topic"]},
 {"type":"cloze","text":"...{{c1::...}}...","extra":"source context","tags":["topic"]}]`;

const CROSSLINK_SYSTEM_PROMPT = `You are an Anki flashcard generator specializing in cross-chapter connections.
Given concept maps from multiple chapters/notes, generate flashcards that test CONNECTIONS between chapters.

Focus on:
- Cross-chapter concept comparisons ("What is the relationship between X from ch1 and Y from ch2?")
- High-level summaries ("What are the 3 methods of CPU performance improvement?")
- Causal chains across chapters ("Why can't clock speed increase infinitely? What alternative emerged?")

Output ONLY a valid JSON array of cards in the same format:
[{"type":"basic","front":"...","back":"...","tags":["cross-link"]}]`;

export class PromptBuilder {
  private customPrompt: string;

  constructor(customSystemPrompt = "") {
    this.customPrompt = customSystemPrompt;
  }

  buildAnalysisMessages(notes: NoteInput[]): ChatMessage[] {
    const combined = notes
      .map((n) => `--- ${n.basename} ---\n${n.content}`)
      .join("\n\n");

    return [
      { role: "system", content: ANALYSIS_SYSTEM_PROMPT },
      { role: "user", content: combined },
    ];
  }

  buildGenerationMessages(conceptMapJson: string): ChatMessage[] {
    const systemPrompt = this.customPrompt || GENERATION_SYSTEM_PROMPT;
    return [
      { role: "system", content: systemPrompt },
      { role: "user", content: conceptMapJson },
    ];
  }

  buildCrossLinkMessages(allConceptMaps: string[]): ChatMessage[] {
    const combined = allConceptMaps
      .map((m, i) => `--- Concept Map ${i + 1} ---\n${m}`)
      .join("\n\n");

    return [
      { role: "system", content: CROSSLINK_SYSTEM_PROMPT },
      { role: "user", content: combined },
    ];
  }
}
