# obsidian-ankigen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an Obsidian plugin that converts markdown study notes into high-quality Anki flashcards via a local LLM proxy (CLIProxyAPI), plus a Linux installer for dependency setup.

**Architecture:** Obsidian plugin (TypeScript) reads notes, sends to CLIProxyAPI (localhost:8317, OpenAI-compatible) for 2-stage LLM analysis (concept map -> cards), then pushes Basic/Cloze cards to Anki via Anki-Connect (localhost:8765). Installer (Bash) detects and sets up all dependencies.

**Tech Stack:** TypeScript, Obsidian API, esbuild, Zod, Anki-Connect REST API, OpenAI-compatible chat completions API, Bash (installer)

**Spec:** `docs/superpowers/specs/2026-03-21-obsidian-ankigen-design.md`

---

## File Structure

```
obsidian-ankigen/
  plugin/
    manifest.json           -- Obsidian plugin metadata (id, name, version, minAppVersion)
    package.json            -- npm deps: obsidian, zod, esbuild, typescript
    tsconfig.json           -- TypeScript config targeting ES2018, module ESNext
    esbuild.config.mjs      -- Build script: bundle src -> main.js
    main.ts                 -- Plugin entry: onload/onunload, ribbon, commands, file-menu
    src/
      types.ts              -- Shared interfaces: NoteInput, Strategy, AnkiConnectNote, ConceptMap, CardOutput, ChatMessage, settings
      settings.ts           -- AnkiGenSettingTab: setting tab UI, defaults, load/save
      collector.ts          -- NoteCollector: read single/folder/multi notes, strip frontmatter
      deck-mapper.ts        -- DeckMapper: file path -> deck name (PARA prefix strip, :: hierarchy)
      token-estimator.ts    -- TokenEstimator: char count -> token estimate, strategy decision
      llm-client.ts         -- LlmClient: requestUrl to CLIProxyAPI, timeout, debug logging
      prompt-builder.ts     -- PromptBuilder: buildAnalysisMessages, buildGenerationMessages, buildCrossLinkMessages
      card-parser.ts        -- CardParser: parse LLM JSON, Zod validate, convert to AnkiConnectNote[]
      anki-client.ts        -- AnkiClient: createDeck, addNotes, modelNames, multi batch
    styles.css              -- Minimal styles for progress modal
  install.sh                -- Linux installer: detect/install Anki, Anki-Connect, CLIProxyAPI, plugin
  docs/
    superpowers/
      specs/2026-03-21-obsidian-ankigen-design.md
      plans/2026-03-21-obsidian-ankigen.md (this file)
```

---

## Task 1: Project Scaffolding

**Files:**
- Create: `plugin/manifest.json`
- Create: `plugin/package.json`
- Create: `plugin/tsconfig.json`
- Create: `plugin/esbuild.config.mjs`
- Create: `plugin/.gitignore`

- [ ] **Step 1: Create manifest.json**

```json
{
  "id": "obsidian-ankigen",
  "name": "AnkiGen",
  "version": "0.1.0",
  "minAppVersion": "1.0.0",
  "description": "Generate Anki flashcards from notes using LLM",
  "author": "namykim",
  "isDesktopOnly": true
}
```

- [ ] **Step 2: Create package.json and install dependencies**

```json
{
  "name": "obsidian-ankigen",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "node esbuild.config.mjs",
    "build": "node esbuild.config.mjs production",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "esbuild": "^0.25.0",
    "obsidian": "^1.7.0",
    "typescript": "^5.7.0",
    "vitest": "^3.0.0",
    "zod": "^3.24.0"
  }
}
```

Run: `cd plugin && npm install`

- [ ] **Step 3: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "baseUrl": ".",
    "inlineSourceMap": true,
    "inlineSources": true,
    "module": "ESNext",
    "target": "ES2018",
    "allowJs": true,
    "noImplicitAny": true,
    "moduleResolution": "node",
    "importHelpers": true,
    "isolatedModules": true,
    "strictNullChecks": true,
    "lib": ["DOM", "ES2018", "ES2021.String"]
  },
  "include": ["**/*.ts"]
}
```

- [ ] **Step 4: Create esbuild.config.mjs**

```javascript
import esbuild from "esbuild";
import process from "process";

const prod = process.argv[2] === "production";

const context = await esbuild.context({
  entryPoints: ["main.ts"],
  bundle: true,
  external: ["obsidian", "electron"],
  format: "cjs",
  target: "es2018",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
```

- [ ] **Step 5: Create .gitignore**

```
node_modules/
main.js
*.js.map
```

- [ ] **Step 6: Verify build works**

Run: `cd plugin && npm run build`
Expected: `main.js` created (will be mostly empty, that's fine)

- [ ] **Step 7: Commit**

```bash
git add plugin/
git commit -m "feat: scaffold obsidian plugin project with esbuild + typescript"
```

---

## Task 2: Types Module

**Files:**
- Create: `plugin/src/types.ts`
- Test: `plugin/src/__tests__/types.test.ts`

- [ ] **Step 1: Write type definitions**

```typescript
// plugin/src/types.ts
import { z } from "zod";

// --- Note Input ---
export interface NoteInput {
  path: string;     // vault-relative path, e.g. "10-Projects/CS/OS/ch05.md"
  content: string;  // markdown content (frontmatter stripped)
  basename: string; // filename without extension, e.g. "ch05"
}

// --- Strategy ---
export type Strategy = "batch" | "individual";

// --- Chat Messages ---
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

// --- Concept Map (Stage 1 output) ---
export const ConceptSchema = z.object({
  name: z.string(),
  type: z.enum(["definition", "relationship", "causal", "procedure"]),
  keywords: z.array(z.string()),
  relatedTo: z.array(z.string()).optional(),
});

export const ConceptMapSchema = z.object({
  title: z.string(),
  concepts: z.array(ConceptSchema),
  feynmanQuestions: z.array(z.string()),
  hasCode: z.boolean(),
  hasFormulas: z.boolean(),
});

export type ConceptMap = z.infer<typeof ConceptMapSchema>;

// --- Card Output (Stage 2 output) ---
export const BasicCardSchema = z.object({
  type: z.literal("basic"),
  front: z.string().min(1),
  back: z.string().min(1),
  tags: z.array(z.string()).optional().default([]),
});

export const ClozeCardSchema = z.object({
  type: z.literal("cloze"),
  text: z.string().min(1).refine((s) => /\{\{c\d+::/.test(s), {
    message: "Cloze text must contain at least one {{c1::...}} deletion",
  }),
  extra: z.string().optional().default(""),
  tags: z.array(z.string()).optional().default([]),
});

export const CardOutputSchema = z.discriminatedUnion("type", [
  BasicCardSchema,
  ClozeCardSchema,
]);

export const CardArraySchema = z.array(CardOutputSchema);

export type CardOutput = z.infer<typeof CardOutputSchema>;

// --- Anki-Connect Note ---
export interface AnkiConnectNote {
  deckName: string;
  modelName: string;
  fields: Record<string, string>;
  options: { allowDuplicate: boolean; duplicateScope: string };
  tags: string[];
}

// --- Settings ---
export interface AnkiGenSettings {
  llmEndpoint: string;
  llmApiKey: string;
  llmModel: string;
  llmTemperature: number;
  maxContextTokens: number;
  ankiConnectUrl: string;
  stripPrefixes: string[];
  deckPrefix: string;
  customSystemPrompt: string;
  generateCrossLinks: boolean;
  llmTimeout: number;
  debugMode: boolean;
  basicModelName: string;
  clozeModelName: string;
}

export const DEFAULT_SETTINGS: AnkiGenSettings = {
  llmEndpoint: "http://localhost:8317/v1/chat/completions",
  llmApiKey: "local-key",
  llmModel: "",
  llmTemperature: 0.3,
  maxContextTokens: 100000,
  ankiConnectUrl: "http://127.0.0.1:8765",
  stripPrefixes: ["00-Inbox", "10-Projects", "20-Areas", "30-Resources", "40-Archives"],
  deckPrefix: "",
  customSystemPrompt: "",
  generateCrossLinks: true,
  llmTimeout: 90000,
  debugMode: false,
  basicModelName: "Basic",
  clozeModelName: "Cloze",
};
```

- [ ] **Step 2: Write Zod schema tests**

```typescript
// plugin/src/__tests__/types.test.ts
import { describe, it, expect } from "vitest";
import { ConceptMapSchema, CardArraySchema } from "../types";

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
});

describe("CardArraySchema", () => {
  it("validates mixed basic and cloze cards", () => {
    const cards = [
      { type: "basic", front: "Q?", back: "A", tags: ["os"] },
      { type: "cloze", text: "클럭은 {{c1::펄스}}이다", extra: "", tags: [] },
    ];
    expect(CardArraySchema.parse(cards)).toHaveLength(2);
  });

  it("rejects card with empty front", () => {
    expect(() => CardArraySchema.parse([{ type: "basic", front: "", back: "A" }])).toThrow();
  });

  it("rejects unknown card type", () => {
    expect(() => CardArraySchema.parse([{ type: "unknown", front: "Q", back: "A" }])).toThrow();
  });
});
```

- [ ] **Step 3: Run tests**

Run: `cd plugin && npx vitest run src/__tests__/types.test.ts`
Expected: All tests PASS

- [ ] **Step 4: Commit**

```bash
git add plugin/src/types.ts plugin/src/__tests__/types.test.ts
git commit -m "feat: add shared types with Zod schemas for concept map and card output"
```

---

## Task 3: Deck Mapper

**Files:**
- Create: `plugin/src/deck-mapper.ts`
- Test: `plugin/src/__tests__/deck-mapper.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// plugin/src/__tests__/deck-mapper.test.ts
import { describe, it, expect } from "vitest";
import { mapPathToDeck } from "../deck-mapper";

const defaultPrefixes = ["00-Inbox", "10-Projects", "20-Areas", "30-Resources", "40-Archives"];

describe("mapPathToDeck", () => {
  it("maps full PARA path to deck hierarchy", () => {
    expect(mapPathToDeck("10-Projects/ComputerScience/OS/ch05.md", defaultPrefixes, ""))
      .toBe("ComputerScience::OS::ch05");
  });

  it("strips multiple PARA prefixes from nested paths", () => {
    expect(mapPathToDeck("10-Projects/CS/algo.md", defaultPrefixes, ""))
      .toBe("CS::algo");
  });

  it("applies deck prefix", () => {
    expect(mapPathToDeck("10-Projects/CS/OS/ch05.md", defaultPrefixes, "Study"))
      .toBe("Study::CS::OS::ch05");
  });

  it("handles path without PARA prefix", () => {
    expect(mapPathToDeck("MyNotes/topic.md", defaultPrefixes, ""))
      .toBe("MyNotes::topic");
  });

  it("handles root-level file", () => {
    expect(mapPathToDeck("note.md", defaultPrefixes, ""))
      .toBe("note");
  });

  it("generates folder-level deck for folder mode", () => {
    expect(mapPathToDeck("10-Projects/ComputerScience/OS", defaultPrefixes, ""))
      .toBe("ComputerScience::OS");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd plugin && npx vitest run src/__tests__/deck-mapper.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement deck-mapper**

```typescript
// plugin/src/deck-mapper.ts

export function mapPathToDeck(
  filePath: string,
  stripPrefixes: string[],
  deckPrefix: string
): string {
  // Remove .md extension if present
  let cleaned = filePath.replace(/\.md$/, "");

  // Split into segments
  let segments = cleaned.split("/");

  // Strip PARA prefixes from the first segment
  if (segments.length > 0) {
    for (const prefix of stripPrefixes) {
      if (segments[0] === prefix) {
        segments = segments.slice(1);
        break;
      }
    }
  }

  // Join with :: for Anki deck hierarchy
  let deck = segments.join("::");

  // Prepend deck prefix if set
  if (deckPrefix) {
    deck = `${deckPrefix}::${deck}`;
  }

  return deck;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd plugin && npx vitest run src/__tests__/deck-mapper.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add plugin/src/deck-mapper.ts plugin/src/__tests__/deck-mapper.test.ts
git commit -m "feat: add deck-mapper — file path to Anki deck hierarchy conversion"
```

---

## Task 4: Token Estimator

**Files:**
- Create: `plugin/src/token-estimator.ts`
- Test: `plugin/src/__tests__/token-estimator.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// plugin/src/__tests__/token-estimator.test.ts
import { describe, it, expect } from "vitest";
import { estimateTokens, decideStrategy } from "../token-estimator";
import type { NoteInput } from "../types";

describe("estimateTokens", () => {
  it("estimates Korean text at ~1.5 chars per token", () => {
    const tokens = estimateTokens("가나다라마바사아자차카타파하"); // 14 chars
    expect(tokens).toBeGreaterThanOrEqual(9);
    expect(tokens).toBeLessThanOrEqual(10);
  });

  it("estimates English text at ~4 chars per token", () => {
    const tokens = estimateTokens("Hello world, this is a test sentence."); // 37 chars
    expect(tokens).toBeGreaterThanOrEqual(8);
    expect(tokens).toBeLessThanOrEqual(10);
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
    const notes = makeNotes(3, 1500); // ~3000 tokens total
    expect(decideStrategy(notes, 100000)).toBe("batch");
  });

  it("returns individual when total tokens exceed limit", () => {
    const notes = makeNotes(200, 1500); // ~200,000 tokens total
    expect(decideStrategy(notes, 100000)).toBe("individual");
  });

  it("returns batch for single note regardless of size", () => {
    const notes = makeNotes(1, 150000); // large single note
    expect(decideStrategy(notes, 100000)).toBe("batch");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd plugin && npx vitest run src/__tests__/token-estimator.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement token-estimator**

```typescript
// plugin/src/token-estimator.ts
import type { NoteInput, Strategy } from "./types";

// Korean chars: ~1.5 chars/token, ASCII: ~4 chars/token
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
  // Single note always uses batch (no benefit to splitting)
  if (notes.length <= 1) return "batch";

  const totalTokens = notes.reduce(
    (sum, note) => sum + estimateTokens(note.content),
    0
  );

  return totalTokens <= maxContextTokens ? "batch" : "individual";
}
```

- [ ] **Step 4: Run tests**

Run: `cd plugin && npx vitest run src/__tests__/token-estimator.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add plugin/src/token-estimator.ts plugin/src/__tests__/token-estimator.test.ts
git commit -m "feat: add token-estimator — auto strategy decision based on content size"
```

---

## Task 5: Card Parser

**Files:**
- Create: `plugin/src/card-parser.ts`
- Test: `plugin/src/__tests__/card-parser.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// plugin/src/__tests__/card-parser.test.ts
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
});

describe("toAnkiNotes", () => {
  it("converts basic card to AnkiConnectNote", () => {
    const cards = [{ type: "basic" as const, front: "Q?", back: "A", tags: ["os"] }];
    const notes = toAnkiNotes(cards, "CS::OS", "Basic", "Cloze", "ch05");
    expect(notes[0].deckName).toBe("CS::OS");
    expect(notes[0].modelName).toBe("Basic");
    expect(notes[0].fields.Front).toBe("Q?");
    expect(notes[0].tags).toContain("ankigen");
    expect(notes[0].tags).toContain("source::ch05");
    expect(notes[0].tags).toContain("os");
  });

  it("converts cloze card to AnkiConnectNote", () => {
    const cards = [{ type: "cloze" as const, text: "{{c1::test}}", extra: "info", tags: [] }];
    const notes = toAnkiNotes(cards, "Deck", "Basic", "Cloze", "note1");
    expect(notes[0].modelName).toBe("Cloze");
    expect(notes[0].fields.Text).toBe("{{c1::test}}");
    expect(notes[0].fields.Extra).toBe("info");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd plugin && npx vitest run src/__tests__/card-parser.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement card-parser**

```typescript
// plugin/src/card-parser.ts
import { CardOutputSchema, type CardOutput, type AnkiConnectNote } from "./types";

interface ParseResult {
  cards: CardOutput[];
  dropped: number;
  parseError?: string;
}

export function parseCardsFromLLM(raw: string): ParseResult {
  // Try to extract JSON from markdown code block
  let jsonStr = raw;
  const codeBlockMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (codeBlockMatch) {
    jsonStr = codeBlockMatch[1].trim();
  }

  // Try to find JSON array in the string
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

  // Validate each card individually, keep valid ones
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
        fields: { Front: card.front, Back: card.back },
        options: { allowDuplicate: false, duplicateScope: "deck" },
        tags: allTags,
      };
    } else {
      return {
        deckName,
        modelName: clozeModelName,
        fields: { Text: card.text, Extra: card.extra || "" },
        options: { allowDuplicate: false, duplicateScope: "deck" },
        tags: allTags,
      };
    }
  });
}
```

- [ ] **Step 4: Run tests**

Run: `cd plugin && npx vitest run src/__tests__/card-parser.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add plugin/src/card-parser.ts plugin/src/__tests__/card-parser.test.ts
git commit -m "feat: add card-parser — LLM JSON response to AnkiConnect note conversion"
```

---

## Task 6: Prompt Builder

**Files:**
- Create: `plugin/src/prompt-builder.ts`
- Test: `plugin/src/__tests__/prompt-builder.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// plugin/src/__tests__/prompt-builder.test.ts
import { describe, it, expect } from "vitest";
import { PromptBuilder } from "../prompt-builder";
import type { NoteInput } from "../types";

const builder = new PromptBuilder();

const sampleNote: NoteInput = {
  path: "10-Projects/CS/OS/ch05.md",
  content: "## 클럭\n클럭 신호란 고주파 전기 펄스...",
  basename: "ch05",
};

describe("PromptBuilder", () => {
  describe("buildAnalysisMessages", () => {
    it("returns system + user messages", () => {
      const msgs = builder.buildAnalysisMessages([sampleNote]);
      expect(msgs).toHaveLength(2);
      expect(msgs[0].role).toBe("system");
      expect(msgs[1].role).toBe("user");
    });

    it("includes note content in user message", () => {
      const msgs = builder.buildAnalysisMessages([sampleNote]);
      expect(msgs[1].content).toContain("클럭 신호란");
    });

    it("system prompt mentions concept map", () => {
      const msgs = builder.buildAnalysisMessages([sampleNote]);
      expect(msgs[0].content).toContain("JSON");
    });
  });

  describe("buildGenerationMessages", () => {
    it("includes concept map in user message", () => {
      const map = '{"title":"test","concepts":[]}';
      const msgs = builder.buildGenerationMessages(map);
      expect(msgs[1].content).toContain(map);
    });

    it("system prompt mentions card types", () => {
      const msgs = builder.buildGenerationMessages("{}");
      expect(msgs[0].content).toContain("basic");
      expect(msgs[0].content).toContain("cloze");
    });
  });

  describe("buildCrossLinkMessages", () => {
    it("includes all concept maps", () => {
      const maps = ['{"title":"ch1"}', '{"title":"ch2"}'];
      const msgs = builder.buildCrossLinkMessages(maps);
      expect(msgs[1].content).toContain("ch1");
      expect(msgs[1].content).toContain("ch2");
    });
  });

  describe("custom system prompt override", () => {
    it("replaces default system prompt when set", () => {
      const custom = new PromptBuilder("My custom prompt");
      const msgs = custom.buildGenerationMessages("{}");
      expect(msgs[0].content).toBe("My custom prompt");
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd plugin && npx vitest run src/__tests__/prompt-builder.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement prompt-builder**

```typescript
// plugin/src/prompt-builder.ts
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
```

- [ ] **Step 4: Run tests**

Run: `cd plugin && npx vitest run src/__tests__/prompt-builder.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add plugin/src/prompt-builder.ts plugin/src/__tests__/prompt-builder.test.ts
git commit -m "feat: add prompt-builder — 2-stage analysis/generation + cross-link prompts"
```

---

## Task 7: LLM Client

**Files:**
- Create: `plugin/src/llm-client.ts`
- Test: `plugin/src/__tests__/llm-client.test.ts`

This module depends on Obsidian's `requestUrl` API. Tests will mock it.

- [ ] **Step 1: Write failing tests**

```typescript
// plugin/src/__tests__/llm-client.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { LlmClient } from "../llm-client";
import type { ChatMessage } from "../types";

// Mock Obsidian's requestUrl
const mockRequestUrl = vi.fn();
vi.mock("obsidian", () => ({ requestUrl: (...args: any[]) => mockRequestUrl(...args) }));

describe("LlmClient", () => {
  let client: LlmClient;

  beforeEach(() => {
    mockRequestUrl.mockReset();
    client = new LlmClient({
      endpoint: "http://localhost:8317/v1/chat/completions",
      apiKey: "test-key",
      model: "test-model",
      temperature: 0.3,
      timeout: 5000,
      debug: false,
    });
  });

  it("sends correct request format", async () => {
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: "response" } }] },
    });

    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "usr" },
    ];
    await client.chat(messages);

    expect(mockRequestUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://localhost:8317/v1/chat/completions",
        method: "POST",
      })
    );

    const body = JSON.parse(mockRequestUrl.mock.calls[0][0].body);
    expect(body.model).toBe("test-model");
    expect(body.messages).toEqual(messages);
    expect(body.temperature).toBe(0.3);
    expect(body.stream).toBe(false);
  });

  it("returns content from response", async () => {
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: '{"result":"ok"}' } }] },
    });

    const result = await client.chat([{ role: "user", content: "test" }]);
    expect(result).toBe('{"result":"ok"}');
  });

  it("throws on non-200 status", async () => {
    mockRequestUrl.mockResolvedValue({ status: 500, text: "Internal Error" });
    await expect(client.chat([{ role: "user", content: "test" }])).rejects.toThrow();
  });

  it("includes auth header when apiKey is set", async () => {
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: "ok" } }] },
    });

    await client.chat([{ role: "user", content: "test" }]);
    const headers = mockRequestUrl.mock.calls[0][0].headers;
    expect(headers.Authorization).toBe("Bearer test-key");
  });

  it("omits auth header when apiKey is empty", async () => {
    client = new LlmClient({
      endpoint: "http://localhost:8317/v1/chat/completions",
      apiKey: "",
      model: "",
      temperature: 0.3,
      timeout: 5000,
      debug: false,
    });
    mockRequestUrl.mockResolvedValue({
      status: 200,
      json: { choices: [{ message: { content: "ok" } }] },
    });

    await client.chat([{ role: "user", content: "test" }]);
    const headers = mockRequestUrl.mock.calls[0][0].headers;
    expect(headers.Authorization).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd plugin && npx vitest run src/__tests__/llm-client.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement llm-client**

```typescript
// plugin/src/llm-client.ts
import { requestUrl } from "obsidian";
import type { ChatMessage } from "./types";

export interface LlmClientConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  temperature: number;
  timeout: number;
  debug: boolean;
}

export class LlmClient {
  private config: LlmClientConfig;

  constructor(config: LlmClientConfig) {
    this.config = config;
  }

  async chat(messages: ChatMessage[]): Promise<string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.config.apiKey) {
      headers["Authorization"] = `Bearer ${this.config.apiKey}`;
    }

    const bodyObj: Record<string, any> = {
      messages,
      temperature: this.config.temperature,
      stream: false,
    };
    if (this.config.model) {
      bodyObj.model = this.config.model;
    }
    const body = JSON.stringify(bodyObj);

    if (this.config.debug) {
      console.log("[AnkiGen] LLM request:", { messages, model: this.config.model });
    }

    const startTime = Date.now();

    const requestPromise = requestUrl({
      url: this.config.endpoint,
      method: "POST",
      headers,
      body,
      throw: false,
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`LLM request timed out after ${this.config.timeout}ms`)), this.config.timeout)
    );

    const response = await Promise.race([requestPromise, timeoutPromise]);

    const elapsed = Date.now() - startTime;

    if (this.config.debug) {
      console.log(`[AnkiGen] LLM response (${elapsed}ms):`, response.status);
    }

    if (response.status !== 200) {
      throw new Error(
        `LLM API error (${response.status}): ${response.text?.slice(0, 200) || "unknown"}`
      );
    }

    const content = response.json?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("LLM response missing content");
    }

    if (this.config.debug) {
      console.log("[AnkiGen] LLM content:", content.slice(0, 500));
    }

    return content;
  }
}
```

- [ ] **Step 4: Run tests**

Run: `cd plugin && npx vitest run src/__tests__/llm-client.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add plugin/src/llm-client.ts plugin/src/__tests__/llm-client.test.ts
git commit -m "feat: add llm-client — OpenAI-compatible API caller via Obsidian requestUrl"
```

---

## Task 8: Anki Client

**Files:**
- Create: `plugin/src/anki-client.ts`
- Test: `plugin/src/__tests__/anki-client.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// plugin/src/__tests__/anki-client.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AnkiClient } from "../anki-client";

const mockRequestUrl = vi.fn();
vi.mock("obsidian", () => ({ requestUrl: (...args: any[]) => mockRequestUrl(...args) }));

describe("AnkiClient", () => {
  let client: AnkiClient;

  beforeEach(() => {
    mockRequestUrl.mockReset();
    client = new AnkiClient("http://127.0.0.1:8765");
  });

  it("invoke sends correct Anki-Connect format", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: ["Default"], error: null },
    });

    const result = await client.invoke("deckNames");
    expect(result).toEqual(["Default"]);

    const body = JSON.parse(mockRequestUrl.mock.calls[0][0].body);
    expect(body.action).toBe("deckNames");
    expect(body.version).toBe(6);
  });

  it("throws on Anki-Connect error", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: null, error: "deck not found" },
    });

    await expect(client.invoke("deckNames")).rejects.toThrow("deck not found");
  });

  it("ping returns true when connected", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: ["Default"], error: null },
    });

    expect(await client.ping()).toBe(true);
  });

  it("ping returns false on connection error", async () => {
    mockRequestUrl.mockRejectedValue(new Error("connection refused"));
    expect(await client.ping()).toBe(false);
  });

  it("createDeck sends correct params", async () => {
    mockRequestUrl.mockResolvedValue({ json: { result: 12345, error: null } });

    await client.createDeck("CS::OS::ch05");
    const body = JSON.parse(mockRequestUrl.mock.calls[0][0].body);
    expect(body.action).toBe("createDeck");
    expect(body.params.deck).toBe("CS::OS::ch05");
  });

  it("addNotes sends batch and returns results", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: [111, null, 333], error: null },
    });

    const notes = [
      { deckName: "D", modelName: "Basic", fields: { Front: "Q1", Back: "A1" }, options: { allowDuplicate: false, duplicateScope: "deck" }, tags: [] },
      { deckName: "D", modelName: "Basic", fields: { Front: "Q2", Back: "A2" }, options: { allowDuplicate: false, duplicateScope: "deck" }, tags: [] },
      { deckName: "D", modelName: "Basic", fields: { Front: "Q3", Back: "A3" }, options: { allowDuplicate: false, duplicateScope: "deck" }, tags: [] },
    ];

    const result = await client.addNotes(notes);
    expect(result.added).toBe(2);
    expect(result.skipped).toBe(1);
  });

  it("getModelNames returns model list", async () => {
    mockRequestUrl.mockResolvedValue({
      json: { result: ["Basic", "Cloze", "기본"], error: null },
    });

    const models = await client.getModelNames();
    expect(models).toContain("Basic");
    expect(models).toContain("Cloze");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd plugin && npx vitest run src/__tests__/anki-client.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement anki-client**

```typescript
// plugin/src/anki-client.ts
import { requestUrl } from "obsidian";
import type { AnkiConnectNote } from "./types";

export interface AddNotesResult {
  added: number;
  skipped: number;
}

export class AnkiClient {
  private url: string;

  constructor(url: string) {
    this.url = url;
  }

  async invoke(action: string, params: Record<string, any> = {}): Promise<any> {
    const response = await requestUrl({
      url: this.url,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, version: 6, params }),
    });

    const body = response.json;
    if (body.error) {
      throw new Error(`Anki-Connect: ${body.error}`);
    }
    return body.result;
  }

  async ping(): Promise<boolean> {
    try {
      await this.invoke("deckNames");
      return true;
    } catch {
      return false;
    }
  }

  async getModelNames(): Promise<string[]> {
    return await this.invoke("modelNames");
  }

  async createDeck(deckName: string): Promise<number> {
    return await this.invoke("createDeck", { deck: deckName });
  }

  async addNotes(notes: AnkiConnectNote[]): Promise<AddNotesResult> {
    const result: (number | null)[] = await this.invoke("addNotes", { notes });
    const added = result.filter((id) => id !== null).length;
    const skipped = result.length - added;
    return { added, skipped };
  }
}
```

- [ ] **Step 4: Run tests**

Run: `cd plugin && npx vitest run src/__tests__/anki-client.test.ts`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add plugin/src/anki-client.ts plugin/src/__tests__/anki-client.test.ts
git commit -m "feat: add anki-client — Anki-Connect REST API wrapper with batch support"
```

---

## Task 9: Collector + Settings + Main Plugin Entry Point

**Files:**
- Create: `plugin/src/collector.ts`
- Create: `plugin/src/settings.ts`
- Create: `plugin/main.ts`
- Create: `plugin/styles.css`
- Test: `plugin/src/__tests__/collector.test.ts`

This task ties everything together. It depends on Obsidian APIs extensively so it is less unit-testable; manual testing against a real Obsidian vault is needed.

- [ ] **Step 1: Implement collector.ts**

```typescript
// plugin/src/collector.ts
import { App, TFile, TFolder } from "obsidian";
import type { NoteInput } from "./types";

const FRONTMATTER_REGEX = /^---\n[\s\S]*?\n---\n?/;

export function stripFrontmatter(content: string): string {
  return content.replace(FRONTMATTER_REGEX, "").trim();
}

export class NoteCollector {
  private app: App;

  constructor(app: App) {
    this.app = app;
  }

  async collectActiveNote(): Promise<NoteInput[]> {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") return [];
    return [await this.readNote(file)];
  }

  async collectFolder(folder: TFolder): Promise<NoteInput[]> {
    const notes: NoteInput[] = [];
    for (const child of folder.children) {
      if (child instanceof TFile && child.extension === "md") {
        notes.push(await this.readNote(child));
      } else if (child instanceof TFolder) {
        notes.push(...(await this.collectFolder(child)));
      }
    }
    return notes;
  }

  async collectFiles(files: TFile[]): Promise<NoteInput[]> {
    return Promise.all(files.map((f) => this.readNote(f)));
  }

  private async readNote(file: TFile): Promise<NoteInput> {
    const raw = await this.app.vault.read(file);
    return {
      path: file.path,
      content: stripFrontmatter(raw),
      basename: file.basename,
    };
  }
}
```

- [ ] **Step 1b: Write collector frontmatter tests**

```typescript
// plugin/src/__tests__/collector.test.ts
import { describe, it, expect } from "vitest";
import { stripFrontmatter } from "../collector";

describe("stripFrontmatter", () => {
  it("strips YAML frontmatter from start", () => {
    const input = "---\ntitle: test\ntags: [a]\n---\n# Content here";
    expect(stripFrontmatter(input)).toBe("# Content here");
  });

  it("returns content unchanged when no frontmatter", () => {
    expect(stripFrontmatter("# Just content")).toBe("# Just content");
  });

  it("handles empty content after frontmatter", () => {
    expect(stripFrontmatter("---\ntitle: x\n---\n")).toBe("");
  });

  it("handles empty input", () => {
    expect(stripFrontmatter("")).toBe("");
  });

  it("preserves --- inside content (not at start)", () => {
    const input = "# Title\n---\nsome text";
    expect(stripFrontmatter(input)).toBe("# Title\n---\nsome text");
  });
});
```

- [ ] **Step 1c: Run collector tests**

Run: `cd plugin && npx vitest run src/__tests__/collector.test.ts`
Expected: All PASS

- [ ] **Step 2: Implement settings.ts**

```typescript
// plugin/src/settings.ts
import { App, PluginSettingTab, Setting } from "obsidian";
import type AnkiGenPlugin from "../main";
import { DEFAULT_SETTINGS } from "./types";

export class AnkiGenSettingTab extends PluginSettingTab {
  plugin: AnkiGenPlugin;

  constructor(app: App, plugin: AnkiGenPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "AnkiGen Settings" });

    // LLM section
    containerEl.createEl("h3", { text: "LLM Server" });

    new Setting(containerEl)
      .setName("API Endpoint")
      .setDesc("OpenAI-compatible endpoint (e.g., CLIProxyAPI)")
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_SETTINGS.llmEndpoint)
          .setValue(this.plugin.settings.llmEndpoint)
          .onChange(async (v) => { this.plugin.settings.llmEndpoint = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("API Key")
      .setDesc("Bearer token (leave empty if not required)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.llmApiKey)
          .onChange(async (v) => { this.plugin.settings.llmApiKey = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Model")
      .setDesc("Model name (empty = server default)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.llmModel)
          .onChange(async (v) => { this.plugin.settings.llmModel = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Temperature")
      .setDesc("0.0-1.0 (lower = more factual, default 0.3)")
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.llmTemperature))
          .onChange(async (v) => { this.plugin.settings.llmTemperature = parseFloat(v) || 0.3; await this.plugin.saveSettings(); })
      );

    // Anki section
    containerEl.createEl("h3", { text: "Anki Connection" });

    new Setting(containerEl)
      .setName("Anki-Connect URL")
      .setDesc("Default: http://127.0.0.1:8765")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.ankiConnectUrl)
          .onChange(async (v) => { this.plugin.settings.ankiConnectUrl = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Basic model name")
      .setDesc("Anki note type for Basic cards (locale-dependent)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.basicModelName)
          .onChange(async (v) => { this.plugin.settings.basicModelName = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Cloze model name")
      .setDesc("Anki note type for Cloze cards")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.clozeModelName)
          .onChange(async (v) => { this.plugin.settings.clozeModelName = v; await this.plugin.saveSettings(); })
      );

    // Deck mapping section
    containerEl.createEl("h3", { text: "Deck Mapping" });

    new Setting(containerEl)
      .setName("Strip prefixes")
      .setDesc("Comma-separated folder prefixes to remove (PARA)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.stripPrefixes.join(", "))
          .onChange(async (v) => { this.plugin.settings.stripPrefixes = v.split(",").map((s) => s.trim()).filter(Boolean); await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Deck prefix")
      .setDesc("Prepend to all deck names (e.g., Study)")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.deckPrefix)
          .onChange(async (v) => { this.plugin.settings.deckPrefix = v; await this.plugin.saveSettings(); })
      );

    // Advanced section
    containerEl.createEl("h3", { text: "Advanced" });

    new Setting(containerEl)
      .setName("Max context tokens")
      .setDesc("Token limit for batch mode decision (default 100000)")
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.maxContextTokens))
          .onChange(async (v) => { this.plugin.settings.maxContextTokens = parseInt(v) || 100000; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("LLM timeout (ms)")
      .setDesc("Request timeout in milliseconds (default 90000)")
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.llmTimeout))
          .onChange(async (v) => { this.plugin.settings.llmTimeout = parseInt(v) || 90000; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Cross-link cards")
      .setDesc("Generate cross-chapter connection cards in folder/multi mode")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.generateCrossLinks)
          .onChange(async (v) => { this.plugin.settings.generateCrossLinks = v; await this.plugin.saveSettings(); })
      );

    new Setting(containerEl)
      .setName("Debug mode")
      .setDesc("Log prompts and responses to developer console")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.debugMode)
          .onChange(async (v) => { this.plugin.settings.debugMode = v; await this.plugin.saveSettings(); })
      );
  }
}
```

- [ ] **Step 3: Implement main.ts — the full plugin orchestration**

```typescript
// plugin/main.ts
import { Plugin, Notice, TFolder, TFile, Modal, App, Setting } from "obsidian";
import { AnkiGenSettingTab } from "./src/settings";
import { NoteCollector } from "./src/collector";
import { mapPathToDeck } from "./src/deck-mapper";
import { decideStrategy } from "./src/token-estimator";
import { LlmClient } from "./src/llm-client";
import { PromptBuilder } from "./src/prompt-builder";
import { parseCardsFromLLM, toAnkiNotes } from "./src/card-parser";
import { AnkiClient } from "./src/anki-client";
import { ConceptMapSchema, DEFAULT_SETTINGS, type AnkiGenSettings, type AnkiConnectNote, type NoteInput } from "./src/types";

// --- Multi-select modal for choosing notes (checkbox-based) ---
class NoteSelectModal extends Modal {
  private files: TFile[];
  private selected: Set<TFile> = new Set();
  private onSubmit: (files: TFile[]) => void;

  constructor(app: App, files: TFile[], onSubmit: (files: TFile[]) => void) {
    super(app);
    this.files = files;
    this.onSubmit = onSubmit;
  }

  onOpen() {
    this.contentEl.createEl("h3", { text: "Select notes for card generation" });

    const listEl = this.contentEl.createDiv({ cls: "ankigen-note-list" });
    for (const file of this.files) {
      const row = listEl.createDiv({ cls: "ankigen-note-row" });
      const cb = row.createEl("input", { type: "checkbox" }) as HTMLInputElement;
      row.createEl("span", { text: file.path });
      cb.addEventListener("change", () => {
        if (cb.checked) this.selected.add(file);
        else this.selected.delete(file);
      });
    }

    new Setting(this.contentEl)
      .addButton((btn) =>
        btn.setButtonText("Generate").setCta().onClick(() => {
          this.close();
          if (this.selected.size > 0) this.onSubmit([...this.selected]);
          else new Notice("No notes selected");
        })
      )
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => this.close())
      );
  }

  onClose() { this.contentEl.empty(); }
}

// --- Progress modal for individual+synthesis mode ---
class ProgressModal extends Modal {
  private messageEl: HTMLElement;
  private cancelled = false;

  constructor(app: App) {
    super(app);
  }

  onOpen() {
    this.contentEl.createEl("h3", { text: "AnkiGen" });
    this.messageEl = this.contentEl.createEl("p", { text: "Starting..." });
    new Setting(this.contentEl).addButton((btn) =>
      btn.setButtonText("Cancel").onClick(() => { this.cancelled = true; })
    );
  }

  setMessage(msg: string) { this.messageEl.setText(msg); }
  isCancelled(): boolean { return this.cancelled; }

  onClose() { this.cancelled = true; }
}

export default class AnkiGenPlugin extends Plugin {
  settings: AnkiGenSettings = DEFAULT_SETTINGS;

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new AnkiGenSettingTab(this.app, this));

    // Ribbon button: generate from current note
    this.addRibbonIcon("layers", "AnkiGen: Generate cards", async () => {
      await this.generateFromActiveNote();
    });

    // Command: generate from current note
    this.addCommand({
      id: "generate-current-note",
      name: "Generate Anki cards from current note",
      callback: () => this.generateFromActiveNote(),
    });

    // Command: generate from folder
    this.addCommand({
      id: "generate-folder",
      name: "Generate Anki cards from folder",
      callback: () => this.generateFromFolder(),
    });

    // Command: generate from selected notes
    this.addCommand({
      id: "generate-multi",
      name: "Generate Anki cards from selected notes",
      callback: () => this.generateFromMultiSelect(),
    });

    // File explorer context menu
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFolder) {
          menu.addItem((item) =>
            item.setTitle("AnkiGen: Generate cards from folder")
              .setIcon("layers")
              .onClick(() => this.runPipeline(undefined, file))
          );
        } else if (file instanceof TFile && file.extension === "md") {
          menu.addItem((item) =>
            item.setTitle("AnkiGen: Generate cards")
              .setIcon("layers")
              .onClick(() => this.runPipeline([file]))
          );
        }
      })
    );
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  private async generateFromActiveNote() {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice("No active markdown note");
      return;
    }
    await this.runPipeline([file]);
  }

  private async generateFromFolder() {
    const file = this.app.workspace.getActiveFile();
    const folder = file?.parent;
    if (!folder) {
      new Notice("No active folder");
      return;
    }
    await this.runPipeline(undefined, folder);
  }

  private async generateFromMultiSelect() {
    const allFiles = this.app.vault.getMarkdownFiles();
    new NoteSelectModal(this.app, allFiles, async (files) => {
      if (files.length > 0) {
        await this.runPipeline(files);
      }
    }).open();
  }

  private async runPipeline(files?: TFile[], folder?: TFolder) {
    const s = this.settings;
    const collector = new NoteCollector(this.app);
    const ankiClient = new AnkiClient(s.ankiConnectUrl);
    const llmClient = new LlmClient({
      endpoint: s.llmEndpoint,
      apiKey: s.llmApiKey,
      model: s.llmModel,
      temperature: s.llmTemperature,
      timeout: s.llmTimeout,
      debug: s.debugMode,
    });
    const promptBuilder = new PromptBuilder(s.customSystemPrompt);

    // --- Pre-flight checks ---
    if (!(await ankiClient.ping())) {
      new Notice("Anki is not running or Anki-Connect is not installed");
      return;
    }

    // Check LLM server connectivity
    try {
      await llmClient.chat([{ role: "user", content: "ping" }]);
    } catch {
      new Notice(`LLM server (${s.llmEndpoint}) is not reachable`);
      return;
    }

    try {
      const models = await ankiClient.getModelNames();
      if (!models.includes(s.basicModelName)) {
        new Notice(`Anki note type "${s.basicModelName}" not found. Check settings.`);
        return;
      }
      if (!models.includes(s.clozeModelName)) {
        new Notice(`Anki note type "${s.clozeModelName}" not found. Check settings.`);
        return;
      }
    } catch (e) {
      new Notice(`Anki-Connect error: ${e}`);
      return;
    }

    // --- Collect notes ---
    let notes: NoteInput[];
    if (folder) {
      notes = await collector.collectFolder(folder);
    } else if (files) {
      notes = await collector.collectFiles(files);
    } else {
      notes = await collector.collectActiveNote();
    }

    if (notes.length === 0 || notes.every((n) => !n.content.trim())) {
      new Notice("No content to process");
      return;
    }

    // --- Determine deck name ---
    const deckPath = folder ? folder.path : notes[0].path;
    const deckName = mapPathToDeck(
      folder ? folder.path : deckPath,
      s.stripPrefixes,
      s.deckPrefix
    );

    // --- Determine strategy ---
    const strategy = decideStrategy(notes, s.maxContextTokens);

    // --- Execute pipeline ---
    let allAnkiNotes: AnkiConnectNote[] = [];

    if (strategy === "batch") {
      const notice = new Notice("LLM analyzing notes...", 0);
      try {
        allAnkiNotes = await this.runBatch(notes, deckName, llmClient, promptBuilder, notice);
      } finally {
        notice.hide();
      }
    } else {
      // Individual + synthesis with cancellation support
      const modal = new ProgressModal(this.app);
      modal.open();
      try {
        allAnkiNotes = await this.runIndividual(notes, deckName, llmClient, promptBuilder, modal);
      } finally {
        modal.close();
      }
    }

    if (allAnkiNotes.length === 0) {
      new Notice("No cards generated");
      return;
    }

    // --- Send to Anki ---
    new Notice(`Sending ${allAnkiNotes.length} cards to Anki...`);
    await ankiClient.createDeck(deckName);
    const result = await ankiClient.addNotes(allAnkiNotes);
    new Notice(`Done! ${result.added} cards added, ${result.skipped} skipped → ${deckName}`);
  }

  private async runBatch(
    notes: NoteInput[],
    deckName: string,
    llm: LlmClient,
    pb: PromptBuilder,
    notice: Notice
  ): Promise<AnkiConnectNote[]> {
    // Stage 1: analysis (with 1 retry per spec)
    notice.setMessage("Stage 1: Analyzing notes...");
    const stage1Msgs = pb.buildAnalysisMessages(notes);
    let conceptMapJson: string;
    let stage1Success = false;
    for (let attempt = 0; attempt < 2 && !stage1Success; attempt++) {
      try {
        const raw = await llm.chat(stage1Msgs);
        ConceptMapSchema.parse(JSON.parse(raw));
        conceptMapJson = raw;
        stage1Success = true;
      } catch {
        if (attempt === 0) notice.setMessage("Stage 1: Retrying analysis...");
      }
    }
    if (!stage1Success) {
      // Fallback: skip Stage 1, send raw content to Stage 2
      conceptMapJson = notes.map((n) => n.content).join("\n\n");
    }

    // Stage 2: generation (with 1 retry on parse failure per spec)
    notice.setMessage("Stage 2: Generating cards...");
    const stage2Msgs = pb.buildGenerationMessages(conceptMapJson!);
    let cards: any[] = [];
    let dropped = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const cardsRaw = await llm.chat(attempt === 0 ? stage2Msgs : pb.buildGenerationMessages(conceptMapJson!));
      const result = parseCardsFromLLM(cardsRaw);
      if (!result.parseError || attempt === 1) {
        cards = result.cards;
        dropped = result.dropped;
        break;
      }
      notice.setMessage("Stage 2: Parse error, retrying...");
    }

    if (dropped > 0) {
      new Notice(`${dropped} malformed cards dropped`);
    }

    const sourceBasename = notes.length === 1 ? notes[0].basename : deckName.split("::").pop() || "multi";
    return toAnkiNotes(cards, deckName, this.settings.basicModelName, this.settings.clozeModelName, sourceBasename);
  }

  private async runIndividual(
    notes: NoteInput[],
    deckName: string,
    llm: LlmClient,
    pb: PromptBuilder,
    modal: ProgressModal
  ): Promise<AnkiConnectNote[]> {
    const allAnkiNotes: AnkiConnectNote[] = [];
    const allConceptMaps: string[] = [];

    for (let i = 0; i < notes.length; i++) {
      if (modal.isCancelled()) {
        new Notice(`Cancelled after ${i}/${notes.length} notes`);
        break;
      }

      const note = notes[i];
      modal.setMessage(`Processing ${i + 1}/${notes.length}: ${note.basename}`);

      // Stage 1 (with 1 retry per spec)
      let conceptMapJson: string = note.content;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raw = await llm.chat(pb.buildAnalysisMessages([note]));
          ConceptMapSchema.parse(JSON.parse(raw));
          conceptMapJson = raw;
          break;
        } catch {
          if (attempt === 1) conceptMapJson = note.content; // fallback
        }
      }
      allConceptMaps.push(conceptMapJson);

      // Stage 2 (with 1 retry on parse failure)
      let cards: any[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        const cardsRaw = await llm.chat(pb.buildGenerationMessages(conceptMapJson));
        const result = parseCardsFromLLM(cardsRaw);
        if (!result.parseError || attempt === 1) {
          cards = result.cards;
          break;
        }
      }

      const noteDeck = mapPathToDeck(note.path, this.settings.stripPrefixes, this.settings.deckPrefix);
      allAnkiNotes.push(
        ...toAnkiNotes(cards, noteDeck, this.settings.basicModelName, this.settings.clozeModelName, note.basename)
      );
    }

    // Cross-link cards
    if (this.settings.generateCrossLinks && allConceptMaps.length > 1 && !modal.isCancelled()) {
      modal.setMessage("Generating cross-link cards...");
      try {
        const crossRaw = await llm.chat(pb.buildCrossLinkMessages(allConceptMaps));
        const { cards } = parseCardsFromLLM(crossRaw);
        allAnkiNotes.push(
          ...toAnkiNotes(cards, deckName, this.settings.basicModelName, this.settings.clozeModelName, "cross-link")
        );
      } catch {
        new Notice("Cross-link card generation failed, skipping");
      }
    }

    return allAnkiNotes;
  }
}
```

- [ ] **Step 4: Create minimal styles.css**

```css
/* plugin/styles.css */
```
(Empty for now — Modal uses Obsidian's built-in styles)

- [ ] **Step 5: Build and verify no compilation errors**

Run: `cd plugin && npm run build`
Expected: `main.js` generated with no errors

- [ ] **Step 6: Commit**

```bash
git add plugin/main.ts plugin/src/collector.ts plugin/src/settings.ts plugin/styles.css
git commit -m "feat: add main plugin entry point with full pipeline orchestration"
```

---

## Task 10: Integration Test with Real Obsidian Vault

**Files:**
- No new files — manual testing

- [ ] **Step 1: Copy plugin to Obsidian vault**

```bash
mkdir -p ~/learning/Born2BeRoot/.obsidian/plugins/obsidian-ankigen/
cp plugin/main.js plugin/manifest.json plugin/styles.css ~/learning/Born2BeRoot/.obsidian/plugins/obsidian-ankigen/
```

- [ ] **Step 2: Enable plugin in Obsidian**

1. Open Obsidian
2. Settings -> Community plugins -> Enable "AnkiGen"
3. Go to AnkiGen settings and verify defaults are loaded

- [ ] **Step 3: Test pre-flight checks**

1. Close Anki, click AnkiGen ribbon button -> should see "Anki is not running" notice
2. Open Anki (with Anki-Connect), click ribbon button on empty note -> should see "No content to process"

- [ ] **Step 4: Test single note generation**

1. Open a note with content (e.g., `혼공컴운/ch05 CPU 성능 향상 기법.md`)
2. Ensure CLIProxyAPI is running (`cli-proxy-api`)
3. Click AnkiGen ribbon button
4. Verify: notice shows progress stages, cards appear in Anki

- [ ] **Step 5: Test folder generation via command palette**

1. `Ctrl+P` -> "AnkiGen: Generate Anki cards from folder"
2. Verify it processes all notes in the folder

- [ ] **Step 6: Test file explorer right-click**

1. Right-click a folder in file explorer
2. Click "AnkiGen: Generate cards from folder"
3. Verify cards are generated

- [ ] **Step 7: Commit after verifying all works**

```bash
git commit --allow-empty -m "test: manual integration testing verified against real vault"
```

---

## Task 11: Linux Installer

**Files:**
- Create: `install.sh`

- [ ] **Step 1: Write install.sh**

```bash
#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

info()  { echo -e "${GREEN}[✓]${NC} $1"; }
warn()  { echo -e "${YELLOW}[!]${NC} $1"; }
error() { echo -e "${RED}[✗]${NC} $1"; }

echo "=== obsidian-ankigen installer ==="
echo ""

# ─── 1. Detect Anki Desktop ───
echo "[1/4] Checking Anki Desktop..."
ADDONS_PATH=""

if snap list anki-desktop &>/dev/null; then
  ADDONS_PATH="$HOME/snap/anki-desktop/common/addons21"
  info "Found Anki (snap) — addons: $ADDONS_PATH"
elif flatpak list 2>/dev/null | grep -qi anki; then
  ADDONS_PATH="$HOME/.var/app/net.ankiweb.Anki/data/Anki2/addons21"
  info "Found Anki (flatpak) — addons: $ADDONS_PATH"
elif dpkg -l 2>/dev/null | grep -qi anki; then
  ADDONS_PATH="$HOME/.local/share/Anki2/addons21"
  info "Found Anki (apt) — addons: $ADDONS_PATH"
elif command -v anki &>/dev/null; then
  ADDONS_PATH="$HOME/.local/share/Anki2/addons21"
  info "Found Anki (manual/pip) — addons: $ADDONS_PATH"
else
  error "Anki Desktop not found."
  echo "  Install via: sudo snap install anki-desktop"
  echo "  Or visit: https://apps.ankiweb.net/"
  exit 1
fi

# ─── 2. Check Anki-Connect addon ───
echo ""
echo "[2/4] Checking Anki-Connect addon..."
ANKICONNECT_DIR="$ADDONS_PATH/2055492159"

if [ -d "$ANKICONNECT_DIR" ]; then
  info "Anki-Connect already installed"
else
  warn "Anki-Connect not found. Installing from GitHub..."
  mkdir -p "$ANKICONNECT_DIR"
  curl -sL "https://github.com/FooSoft/anki-connect/archive/refs/heads/master.tar.gz" \
    | tar xz --strip-components=1 -C "$ANKICONNECT_DIR" "anki-connect-master/plugin/"
  # Move plugin contents up
  if [ -d "$ANKICONNECT_DIR/plugin" ]; then
    mv "$ANKICONNECT_DIR/plugin/"* "$ANKICONNECT_DIR/"
    rmdir "$ANKICONNECT_DIR/plugin"
  fi
  info "Anki-Connect installed to $ANKICONNECT_DIR"
  warn "⚠ Restart Anki to activate the addon"
fi

# ─── 3. Check CLIProxyAPI ───
echo ""
echo "[3/4] Checking CLIProxyAPI..."

CLI_BIN=""
if command -v cli-proxy-api &>/dev/null; then
  CLI_BIN=$(command -v cli-proxy-api)
elif [ -f "$HOME/.local/bin/cli-proxy-api" ]; then
  CLI_BIN="$HOME/.local/bin/cli-proxy-api"
fi

if [ -n "$CLI_BIN" ]; then
  info "CLIProxyAPI found at $CLI_BIN"
else
  warn "CLIProxyAPI not found. Installing..."

  ARCH=$(uname -m)
  case "$ARCH" in
    x86_64)  ARCH_SUFFIX="amd64" ;;
    aarch64) ARCH_SUFFIX="arm64" ;;
    *)       error "Unsupported architecture: $ARCH"; exit 1 ;;
  esac

  LATEST_URL=$(curl -sL "https://api.github.com/repos/router-for-me/CLIProxyAPI/releases/latest" \
    | grep "browser_download_url.*linux_${ARCH_SUFFIX}.tar.gz" \
    | head -1 | cut -d'"' -f4)

  if [ -z "$LATEST_URL" ]; then
    error "Could not find release for linux_${ARCH_SUFFIX}"
    echo "  Download manually from: https://github.com/router-for-me/CLIProxyAPI/releases"
    exit 1
  fi

  mkdir -p "$HOME/.local/bin"
  curl -sL "$LATEST_URL" | tar xz -C "$HOME/.local/bin/" cli-proxy-api
  chmod +x "$HOME/.local/bin/cli-proxy-api"
  CLI_BIN="$HOME/.local/bin/cli-proxy-api"
  info "CLIProxyAPI installed to $CLI_BIN"
fi

# Check config
if [ ! -f "$HOME/.cli-proxy-api/config.yaml" ]; then
  warn "No config.yaml found. Creating default..."
  mkdir -p "$HOME/.cli-proxy-api"
  cat > "$HOME/.cli-proxy-api/config.yaml" << 'YAML'
host: "127.0.0.1"
port: 8317
auth-dir: "$HOME/.cli-proxy-api"
api-keys:
  - "local-key"
YAML
  info "Default config created at ~/.cli-proxy-api/config.yaml"
fi

# Offer systemd service
echo ""
read -p "  Register CLIProxyAPI as systemd user service (auto-start on login)? [y/N] " -n 1 -r
echo ""
if [[ $REPLY =~ ^[Yy]$ ]]; then
  mkdir -p "$HOME/.config/systemd/user"
  cat > "$HOME/.config/systemd/user/cli-proxy-api.service" << EOF
[Unit]
Description=CLIProxyAPI LLM Proxy
After=network.target

[Service]
ExecStart=$CLI_BIN
WorkingDirectory=$HOME/.cli-proxy-api
Restart=on-failure

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable cli-proxy-api
  systemctl --user start cli-proxy-api
  info "CLIProxyAPI systemd service registered and started"
fi

# ─── 4. Install Obsidian plugin ───
echo ""
echo "[4/4] Installing Obsidian plugin..."

# Find Obsidian vaults
VAULTS=()
while IFS= read -r -d '' vault; do
  VAULTS+=("$(dirname "$vault")")
done < <(find "$HOME" -maxdepth 4 -name ".obsidian" -type d -print0 2>/dev/null)

if [ ${#VAULTS[@]} -eq 0 ]; then
  error "No Obsidian vaults found"
  exit 1
fi

echo "  Found vaults:"
for i in "${!VAULTS[@]}"; do
  echo "    [$i] ${VAULTS[$i]}"
done

read -p "  Select vault number: " VAULT_IDX
VAULT="${VAULTS[$VAULT_IDX]}"

PLUGIN_DIR="$VAULT/.obsidian/plugins/obsidian-ankigen"
mkdir -p "$PLUGIN_DIR"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/plugin/main.js" ]; then
  cp "$SCRIPT_DIR/plugin/main.js" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/manifest.json" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/styles.css" "$PLUGIN_DIR/"
  info "Plugin installed to $PLUGIN_DIR"
else
  warn "plugin/main.js not found. Building..."
  (cd "$SCRIPT_DIR/plugin" && npm install && npm run build)
  cp "$SCRIPT_DIR/plugin/main.js" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/manifest.json" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/styles.css" "$PLUGIN_DIR/"
  info "Plugin built and installed to $PLUGIN_DIR"
fi

echo ""
echo "=== Installation complete ==="
echo ""
echo "Next steps:"
echo "  1. Start/restart Anki"
echo "  2. Restart Obsidian"
echo "  3. Enable AnkiGen in Settings -> Community Plugins"
echo "  4. Configure AnkiGen settings (API endpoint, model, etc.)"
```

- [ ] **Step 2: Make executable and test**

Run: `chmod +x install.sh && bash -n install.sh`
Expected: No syntax errors

- [ ] **Step 3: Test installer on current system**

Run: `./install.sh`
Expected:
- [1/4] Finds Anki snap ✓
- [2/4] Checks/installs Anki-Connect
- [3/4] Finds existing CLIProxyAPI ✓
- [4/4] Lists vault, installs plugin

- [ ] **Step 4: Commit**

```bash
git add install.sh
git commit -m "feat: add Linux installer — auto-detect Anki/CLIProxyAPI/Obsidian and setup"
```

---

## Task 12: Run All Tests + Final Commit

- [ ] **Step 1: Run full test suite**

Run: `cd plugin && npx vitest run`
Expected: All tests pass

- [ ] **Step 2: Build production bundle**

Run: `cd plugin && npm run build`
Expected: `main.js` generated

- [ ] **Step 3: Final commit**

```bash
git add -A
git commit -m "chore: verify all tests pass and production build succeeds"
```
