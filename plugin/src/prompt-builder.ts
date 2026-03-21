import type { ChatMessage, NoteInput } from "./types";

const ANALYSIS_SYSTEM_PROMPT = `You are an expert computer science educator analyzing a student's study notes.

The student writes notes using a Feynman technique approach: they attend lectures, then reconstruct key ideas in their own words using markdown. Their headings often contain questions or keywords, and the body contains their personal explanations — not textbook copies. Each time they write, the phrasing is different and creative.

Your job: extract the DEEP STRUCTURE of what they learned — not surface text.

Instructions:
- Identify the core concepts and their TRUE relationships (not just what's adjacent in the text)
- Distinguish between: what they UNDERSTAND well vs. what they're CONFUSED about (vague/incorrect explanations)
- Extract the WHY and HOW chains — not just WHAT something is
- Note where concepts connect to broader CS fundamentals (OS, networking, architecture, algorithms, etc.)
- Identify question-form headings (Feynman questions) — these reveal what the student thinks is important
- Detect code, formulas, and diagrams

Output ONLY a valid JSON object:
{
  "title": "topic",
  "concepts": [
    {"name": "concept", "type": "definition|relationship|causal|procedure", "keywords": ["k1"], "relatedTo": ["other"], "depth": "surface|understanding|mastery", "whyItMatters": "one sentence on why this concept matters in CS"}
  ],
  "feynmanQuestions": ["questions from headings"],
  "misconceptionRisks": ["areas where the student's explanation suggests possible misunderstanding"],
  "deepConnections": ["connections to broader CS concepts not explicitly in the notes"],
  "hasCode": false,
  "hasFormulas": false
}`;

const GENERATION_SYSTEM_PROMPT = `You are creating Anki flashcards for an aspiring top-tier computer scientist. This is NOT about memorizing definitions. The goal is ACTIVE RECALL that forces the student to EXPLAIN, REASON, and CONNECT concepts — like a viva voce exam.

The student's notes are personal reconstructions of lecture content using the Feynman technique. DO NOT create cards that just punch holes in their exact phrasing — they wrote it creatively each time, so rote-matching their words is pointless.

PHILOSOPHY:
- Every card should require THINKING, not pattern-matching
- The student should be able to answer by EXPLAINING TO SOMEONE, not by reciting
- Cards should test WHETHER YOU TRULY UNDERSTAND, not whether you memorized the sentence
- Wrong answers should be INSTRUCTIVE — the card itself teaches something

BASIC CARDS — Use for reasoning and explanation:
- "Why does X work this way?" → answer requires causal reasoning
- "If X changed, what would happen to Y?" → counterfactual thinking
- "Explain X to someone who only knows Y" → Feynman-style explanation
- "What problem does X solve, and why can't we use Y instead?" → design justification
- "You're debugging a system where X is happening. What's the most likely cause?" → applied diagnosis
- NEVER just "What is X?" → that tests recall, not understanding

CLOZE CARDS — Use for structural relationships and processes, but REFRAME the knowledge:
- DO NOT copy the student's exact sentence and blank out a word
- Instead, express the SAME knowledge in a DIFFERENT formulation:
  - If the student wrote "A causes B because of C" → cloze: "The reason {{c1::B}} occurs is that {{c2::A}} triggers it via {{c3::the mechanism of C}}"
  - If the student described a process → create a cloze that tests the ORDER or the REASON for each step
  - Use cloze for: taxonomies, sequences, cause-effect chains, design trade-offs
- Multiple cloze deletions per card are encouraged when testing relationships

DIFFICULTY CALIBRATION:
- 30% foundational: core definitions reframed as "explain why this matters"
- 50% intermediate: connections, trade-offs, "what if" scenarios
- 20% advanced: cross-concept reasoning, system design implications, edge cases

LANGUAGE: Match the source content language.

Output ONLY a valid JSON array:
[{"type":"basic","front":"...","back":"...","tags":["topic"]},
 {"type":"cloze","text":"...{{c1::...}}...","extra":"source context","tags":["topic"]}]`;

const CROSSLINK_SYSTEM_PROMPT = `You are creating Anki flashcards that test CROSS-CUTTING understanding across multiple CS topics.

These cards should make the student realize that concepts from different chapters are deeply connected — the kind of insight that separates a great engineer from someone who just passed the exam.

Card types to generate:

1. ARCHITECTURAL REASONING:
   "You're designing a system that needs X (from ch1). How does Y (from ch2) constrain your choices?"

2. TRADE-OFF ANALYSIS:
   "Compare the trade-offs between approach A (ch1) and approach B (ch3). When would you choose each?"

3. FAILURE ANALYSIS:
   "If component X (ch1) fails in a system using Y (ch2), what cascade of effects would you expect?"

4. HISTORICAL EVOLUTION:
   "Why did the industry move from X (ch1) to Y (ch3)? What fundamental limitation drove this change?"

5. SYNTHESIS:
   "Explain how concepts A (ch1), B (ch2), and C (ch3) work together in a real system like [concrete example]"

These should feel like senior engineer interview questions, not textbook review questions.

LANGUAGE: Match the source content language.

Output ONLY a valid JSON array:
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
