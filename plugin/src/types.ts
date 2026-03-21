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
  depth: z.enum(["surface", "understanding", "mastery"]).optional(),
  whyItMatters: z.string().optional(),
});

export const ConceptMapSchema = z.object({
  title: z.string(),
  concepts: z.array(ConceptSchema),
  feynmanQuestions: z.array(z.string()),
  misconceptionRisks: z.array(z.string()).optional(),
  deepConnections: z.array(z.string()).optional(),
  hasCode: z.boolean(),
  hasFormulas: z.boolean(),
});

export type ConceptMap = z.infer<typeof ConceptMapSchema>;

// --- Card Output (Stage 2 output) — Socratic/Elaborative format ---
export const BasicCardSchema = z.object({
  type: z.literal("basic"),
  front: z.string().min(1),
  hint: z.string().optional().default(""),
  back: z.string().min(1),
  explanation: z.string().optional().default(""),
  context: z.string().optional().default(""),
  difficulty: z.enum(["basic", "intermediate", "advanced"]).optional().default("intermediate"),
  tags: z.array(z.string()).optional().default([]),
});

export const ClozeCardSchema = z.object({
  type: z.literal("cloze"),
  text: z.string().min(1).refine((s) => /\{\{c\d+::/.test(s), {
    message: "Cloze text must contain at least one {{c1::...}} deletion",
  }),
  hint: z.string().optional().default(""),
  extra: z.string().optional().default(""),
  explanation: z.string().optional().default(""),
  context: z.string().optional().default(""),
  difficulty: z.enum(["basic", "intermediate", "advanced"]).optional().default("intermediate"),
  tags: z.array(z.string()).optional().default([]),
});

export const CardOutputSchema = z.discriminatedUnion("type", [
  BasicCardSchema,
  ClozeCardSchema,
]);

export const CardArraySchema = z.array(CardOutputSchema);

export type CardOutput = z.infer<typeof CardOutputSchema>;

// --- Custom Anki Model Names ---
export const ANKIGEN_BASIC_MODEL = "AnkiGen-Socratic";
export const ANKIGEN_CLOZE_MODEL = "AnkiGen-Cloze";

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
  llmModel: "claude-opus-4-6",
  llmTemperature: 0.7,
  maxContextTokens: 1000000,
  ankiConnectUrl: "http://127.0.0.1:8765",
  stripPrefixes: ["00-Inbox", "10-Projects", "20-Areas", "30-Resources", "40-Archives"],
  deckPrefix: "",
  customSystemPrompt: "",
  generateCrossLinks: true,
  llmTimeout: 300000,
  debugMode: false,
  basicModelName: "AnkiGen-Socratic",
  clozeModelName: "AnkiGen-Cloze",
};
