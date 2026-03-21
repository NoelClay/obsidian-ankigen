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

    it("system prompt mentions concept map JSON schema", () => {
      const msgs = builder.buildAnalysisMessages([sampleNote]);
      expect(msgs[0].content).toContain("JSON");
      expect(msgs[0].content).toContain("concepts");
    });

    it("combines multiple notes with separators", () => {
      const note2: NoteInput = { path: "ch06.md", content: "content2", basename: "ch06" };
      const msgs = builder.buildAnalysisMessages([sampleNote, note2]);
      expect(msgs[1].content).toContain("--- ch05 ---");
      expect(msgs[1].content).toContain("--- ch06 ---");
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

    it("uses cross-link system prompt", () => {
      const msgs = builder.buildCrossLinkMessages(["map1"]);
      expect(msgs[0].content).toContain("cross-chapter");
    });
  });

  describe("custom system prompt override", () => {
    it("replaces default generation system prompt when set", () => {
      const custom = new PromptBuilder("My custom prompt");
      const msgs = custom.buildGenerationMessages("{}");
      expect(msgs[0].content).toBe("My custom prompt");
    });

    it("does not affect analysis prompt", () => {
      const custom = new PromptBuilder("My custom prompt");
      const msgs = custom.buildAnalysisMessages([sampleNote]);
      expect(msgs[0].content).not.toBe("My custom prompt");
    });
  });
});
